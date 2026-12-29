"""Exercise the actual installer in an empty home with simulated N0C HTTP replies."""
import os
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
 hash=$(cut -d: -f2 "$HOME/.groovely-passwd")
 printf %s "$password" | perl -e 'exit(crypt(<STDIN>,$ARGV[0]) eq $ARGV[0] ? 0 : 1)' "$hash"
 cat "$HOME/groovely/${file:-index.html}"
else
 grep -q 'Require valid-user' "$HOME/groovely/.htaccess"
 echo "$STATUS"
fi
''')
        curl.chmod(0o700)

    def install(self, status='401'):
        env = dict(os.environ, HOME=str(self.home), PATH=str(self.home)+':'+os.environ['PATH'], STATUS=status)
        return subprocess.run(['bash','install.sh'],env=env,capture_output=True,text=True)

    def test_install(self):
        proc=self.install()
        self.assertEqual(proc.returncode,0,proc.stderr)
        self.assertIn('Groovely installed', proc.stdout)
        for path in Path('public').rglob('*'):
            if path.is_file():
                self.assertEqual(path.read_bytes(),(self.root/path.relative_to('public')).read_bytes())
        self.assertNotEqual(self.install().returncode,0)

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
