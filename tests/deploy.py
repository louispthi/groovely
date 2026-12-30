"""Use a disposable home and SSH transport. No hosting credentials or network."""
import io
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from scripts import release


class Updates(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sha = subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
        cls.package = release.pack(cls.sha)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.site = self.home/'groovely'
        shutil.copytree('public',self.site)
        self.auth = self.site/'.htaccess'
        self.auth.write_text('AuthName "Groovely"\nRequire valid-user\n')
        (self.home/'.groovely-passwd').write_text('unchanged')
        (self.home/'.ssh').mkdir()
        self.keys = self.home/'.ssh/authorized_keys'
        self.keys.write_text('# existing entry\n')
        self.env = dict(os.environ, HOME=str(self.home), PATH=str(self.home)+':'+os.environ['PATH'],
                        PH_USER='test',PH_DEPLOY_KEY='test-only',GITHUB_SHA=self.sha,
                        GITHUB_REPOSITORY='louispthi/groovely',GITHUB_STEP_SUMMARY=str(self.home/'summary'))
        self.enable()
        self.mock('gh', 'echo "$GITHUB_SHA"')
        self.mock('curl','echo -n 401')
        self.mock('ssh','''[[ "$*" == *StrictHostKeyChecking=yes* ]]
[[ "$*" == *"test@node5-ca.n0c.com groovely-update" ]]
export SSH_ORIGINAL_COMMAND=groovely-update
exec python3 -I "$HOME/.groovely-deploy/receive.py" receive''')

    def mock(self,name,code):
        executable=self.home/name
        executable.write_text('#!/bin/bash\nset -eu\n'+code+'\n')
        executable.chmod(0o700)

    def enable(self):
        subprocess.run(['bash','enable.sh'],env=self.env,check=True,capture_output=True)

    def publish(self):
        return subprocess.run(['bash','scripts/deploy.sh'],env=self.env,capture_output=True,text=True)

    def snapshot(self):
        return {path:path.read_bytes() for path in self.home.rglob('*') if path.is_file()}

    def test_restricted_key(self):
        lines=self.keys.read_text()
        self.assertTrue(lines.startswith('# existing entry\n'))
        self.assertIn('restrict,command="',lines)
        self.assertIn('.groovely-deploy/receive.py receive" ssh-ed25519 ',lines)
        self.assertEqual((self.home/'groovely-actions.key').stat().st_mode & 0o777,0o600)
        with self.assertRaises(subprocess.CalledProcessError):
            self.enable()
        self.assertEqual(lines,self.keys.read_text())
        bad=subprocess.run([sys.executable,'-I','scripts/release.py','receive'],
                           input=self.package,env=dict(self.env,SSH_ORIGINAL_COMMAND='other'),capture_output=True)
        self.assertNotEqual(bad.returncode,0)

    def test_retired_assets(self):
        with zipfile.ZipFile(io.BytesIO(self.package)) as archive:
            self.assertTrue(release.RETIRED.isdisjoint(archive.namelist()))
        with zipfile.ZipFile(io.BytesIO(release.pack(self.sha, update=True))) as archive:
            for name in release.RETIRED:
                self.assertEqual(archive.read(name), b'')
        self.assertEqual(self.publish().returncode, 0)
        for name in release.RETIRED:
            self.assertFalse((self.site / name).exists())

    def test_update(self):
        (self.site/'app.js').write_text('old')
        (self.site/'local.txt').write_text('preserve')
        prior=self.snapshot()
        result=self.publish()
        self.assertEqual(result.returncode,0,result.stderr)
        with zipfile.ZipFile(io.BytesIO(self.package)) as archive:
            for name in archive.namelist():
                self.assertEqual((self.site/name).read_bytes(), archive.read(name))
            for path,data in prior.items():
                if not path.is_relative_to(self.site) or str(path.relative_to(self.site)) not in archive.namelist():
                    self.assertEqual(path.read_bytes(),data)
        self.assertIn(self.sha[:12],(self.site/'index.html').read_text())

    def prepare_login(self):
        self.auth.write_text("# N0C settings\n"+Path("install.sh").read_text().split("<<RULES\n")[1]
                             .split("\nRULES")[0].replace("$credentials", str(self.home/".groovely-passwd")))
        password = self.home/'.groovely-passwd'
        password.write_text('groovely:$2y$11$'+'A'*53)
        password.chmod(0o644)
        self.mock('curl','''path=${!#}
name=${path#https://groovely.louispthibault.ca/}
if grep -q 'Require valid-user' "$HOME/groovely/.htaccess"; then echo -n 401
elif [[ -z "$name" ]]; then printf "X-Groovely: login\\n200"
elif [[ "$name" == app.js || "$name" == spotify.js ]]; then echo -n 401
else cat "$HOME/.groovely-deploy/game/$name"; fi''')
        self.state=self.home/'.groovely-deploy'
        self.state.chmod(0o700)

    def activate_login(self):
        return subprocess.run([sys.executable,'-I','server/activate.py'],env=self.env,capture_output=True,text=True)

    def test_login_upgrade_and_next_publish(self):
        self.prepare_login()
        result=self.activate_login()
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertIn('# N0C settings',self.auth.read_text())
        self.assertNotIn('Require valid-user',self.auth.read_text())
        self.assertEqual((self.home/'.groovely-passwd').stat().st_mode & 0o777,0o600)
        self.assertEqual({p.name for p in self.site.iterdir()},{'.htaccess','gate.php'})
        self.assertNotEqual(self.activate_login().returncode,0)
        (self.state/'game'/'app.js').write_text('old')
        result=self.publish()
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertIn(self.sha[:12],(self.state/'game'/'app.js').read_text())
        self.assertFalse((self.site/'app.js').exists())
        self.mock('curl','echo -n 200')
        self.assertNotEqual(self.publish().returncode,0)

    def test_login_activation_rollback(self):
        self.prepare_login()
        self.mock('curl','echo -n 401')
        before=self.snapshot()
        result=self.activate_login()
        self.assertNotEqual(result.returncode,0)
        self.assertIn('Restored the original password prompt',result.stdout)
        self.assertEqual((self.home/'.groovely-passwd').stat().st_mode & 0o777,0o644)
        self.assertFalse((self.state/'game').exists())
        for path, data in before.items():
            self.assertEqual(path.read_bytes(),data)

    def test_invalid_spotify_configuration(self):
        with patch.dict(os.environ, SPOTIFY_CLIENT_ID='invalid value'):
            with self.assertRaisesRegex(ValueError, 'Invalid Spotify Client ID'):
                release.pack(self.sha)

    def test_unconfigured(self):
        del self.env['PH_DEPLOY_KEY']
        self.assertEqual(self.publish().returncode,0)
        self.assertIn('not configured',(self.home/'summary').read_text())

    def test_stale(self):
        self.mock('gh','echo different')
        prior=self.snapshot()
        self.assertNotEqual(self.publish().returncode,0)
        self.assertEqual(prior,self.snapshot())

    def test_unsafe_site(self):
        for bad in ('200','301','403'):
            self.mock('curl','echo -n '+bad)
            self.assertNotEqual(self.publish().returncode,0)
        self.mock('curl','echo -n 401')
        self.auth.unlink()
        self.assertNotEqual(self.publish().returncode,0)

    def test_packer_rejects_undeclared_javascript(self):
        paths = subprocess.check_output(['git','ls-files','-z','--','public'])
        with patch.object(release.subprocess,'check_output',return_value=paths+b'public/notes.js\0'):
            with self.assertRaisesRegex(ValueError,'declared'):
                release.pack(self.sha)

    def test_invalid_files(self):
        for bad in ('../index.html','.htaccess','file.php','Samples/test.js','a.js.php'):
            with self.assertRaises(ValueError):
                release.validate([*release.REQUIRED,bad])
        with self.assertRaises(ValueError):
            release.validate(['index.html'])
        (self.site/'index.html').unlink()
        (self.site/'index.html').symlink_to(self.home/'.groovely-passwd')
        self.assertNotEqual(self.publish().returncode,0)

    def test_rollback(self):
        (self.site/'index.html').write_text('previous')
        (self.site/'app.js').unlink()
        prior=self.snapshot()
        with patch.object(release,'private_site',side_effect=[None,ValueError('lost protection')]):
            with self.assertRaisesRegex(ValueError,'lost protection'):
                release.receive(self.home,io.BytesIO(self.package))
        for path,data in prior.items():
            self.assertEqual(data,path.read_bytes())
        self.assertFalse((self.site/'app.js').exists())


if __name__=='__main__':
    unittest.main()
