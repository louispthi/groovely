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
