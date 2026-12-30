"""Exercise the actual installer in an empty home with simulated N0C HTTP replies."""
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
import unittest

class Install(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        self.root = self.home / "groovely"
        self.root.mkdir()
        curl = self.home / "curl"
        curl.write_text('''#!/bin/bash
set -eu
target=${!#}
[[ $target == https://groovely.louispthibault.ca/* ]]
file=${target#https://groovely.louispthibault.ca/}
if [[ "$*" == *"--config -"* ]]; then
 read -r _ _ value
 password=${value#*groovely:}
 password=${password%?}
 if [[ ${AUTH_FAIL:-0} == 1 || ( ${APACHE_OTHER_USER:-0} == 1 && $(stat -c %a "$HOME/.groovely-passwd") != 644 ) ]]; then
   printf 'Internal Server Error\n500'
   exit 0
 fi
 hash=$(cut -d: -f2 "$HOME/.groovely-passwd")
 printf %s "$password" | perl -e 'exit(crypt(<STDIN>,$ARGV[0]) eq $ARGV[0] ? 0 : 1)' "$hash"
 cat "$HOME/groovely/${file:-index.html}"
 printf '\n200'
else
 grep -q 'Require valid-user' "$HOME/groovely/.htaccess"
 echo "$STATUS"
fi
''')
        curl.chmod(0o700)

    def install(self, status='401', **options):
        env = dict(os.environ, HOME=str(self.home), PATH=str(self.home)+':'+os.environ['PATH'], STATUS=status, **options)
        return subprocess.run(['bash','install.sh'],env=env,capture_output=True,text=True)

    def test_install(self):
        proc=self.install()
        self.assertEqual(proc.returncode,0,proc.stderr)
        self.assertIn('Groovely installed', proc.stdout)
        for path in Path('public').rglob('*'):
            if path.is_file():
                self.assertEqual(path.read_bytes(),(self.root/path.relative_to('public')).read_bytes())
        self.assertNotEqual(self.install().returncode,0)

    def test_installer_only_copies_the_declared_release(self):
        src=self.home/'setup'
        shutil.copytree('public',src/'public')
        shutil.copy('install.sh',src)
        (src/'public'/'notes.js').write_text('local draft')
        target=src/'public'/'game.js'
        target.unlink()
        target.symlink_to('spotify.js')
        def run():
            return subprocess.run(['bash',str(src/'install.sh')],capture_output=True,text=True,
                env=dict(os.environ,HOME=str(self.home),PATH=str(self.home)+':'+os.environ['PATH'],STATUS='401'))
        self.assertNotEqual(run().returncode,0)
        self.assertFalse(list(self.root.iterdir()))
        self.assertFalse((self.home/'.groovely-passwd').exists())
        target.unlink()
        shutil.copy('public/game.js',target)
        self.assertEqual(run().returncode,0)
        self.assertFalse((self.root/'notes.js').exists())

    def test_web_server_runs_as_separate_user(self):
        proc=self.install(APACHE_OTHER_USER='1')
        self.assertEqual(proc.returncode,0,proc.stderr)
        self.assertIn('Groovely installed',proc.stdout)
        self.assertEqual((self.home/'.groovely-passwd').stat().st_mode & 0o777,0o644)
        self.assertFalse((self.root/'.groovely-passwd').exists())

    def test_authenticated_error_rolls_back(self):
        proc=self.install(AUTH_FAIL='1')
        self.assertNotEqual(proc.returncode,0)
        self.assertIn('HTTP 500',proc.stderr)
        self.assertNotIn('Password:',proc.stdout)
        self.assertFalse(list(self.root.iterdir()))
        self.assertFalse((self.home/'.groovely-passwd').exists())

    def test_open_site(self):
        self.assertNotEqual(self.install('200').returncode,0)
        self.assertFalse(list(self.root.iterdir()))
        self.assertFalse((self.home/'.groovely-passwd').exists())

    def test_existing_site(self):
        (self.root/'.htaccess').write_text('existing')
        self.assertNotEqual(self.install().returncode,0)
        self.assertEqual((self.root/'.htaccess').read_text(),'existing')

if __name__=='__main__':
    unittest.main()
