"""One-time transition from Basic auth, run in the N0C terminal as the site owner."""
import fcntl
import importlib.util
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
RECEIVER = HERE.parent / "scripts" / "release.py"
spec = importlib.util.spec_from_file_location("release", RECEIVER)
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)
require = release.require


def session_rules(old):
    # Preserve N0C-managed redirect and PHP settings. Remove only the installer block.
    first = old.index("AuthType Basic")
    last = old.index("DirectoryIndex index.html", first) + len("DirectoryIndex index.html")
    block = old[first:last].splitlines()
    require(len(block) == 5 and block[1] == 'AuthName "Groovely"' and
            block[2].startswith('AuthUserFile "') and block[2].endswith('/.groovely-passwd"') and
            block[3] == 'Require valid-user', "Unexpected password rules. No changes made.")
    trailing = old[last:].removeprefix(
        "\nRewriteEngine On\nRewriteCond %{HTTPS} !=on\n"
        "RewriteRule ^ https://groovely.louispthibault.ca%{REQUEST_URI} [R=302,L]")
    return old[:first] + (HERE / "rules").read_text() + trailing


def verify(state):
    release.private_site(True)
    for path in ("entry.js", "entry.css", "type.css", "record.js"):
        body = subprocess.check_output(["curl", "-q", "-fsS", "--max-time", "15",
                                        release.SITE + "/" + path])
        require(body == (state / "game" / path).read_bytes(), "Unexpected response for " + path)


def activate(home):
    os.umask(0o077)
    web, state = home / "groovely", home / ".groovely-deploy"
    password, auth = home / ".groovely-passwd", web / ".htaccess"
    receiver = state / "receive.py"
    game = state / "game"
    require(all(d.is_dir() and not d.is_symlink() for d in (web, state)),
            "The protected installation and GitHub deployment must be enabled first.")
    with (state / "lock").open("a") as lock, tempfile.TemporaryDirectory(dir=state) as work:
        fcntl.flock(lock, fcntl.LOCK_EX)
        require(not game.exists(), "Login already configured. No changes made.")
        require(all(p.is_file() and not p.is_symlink() for p in (password, auth, receiver)),
                "Check the protected installation.")
        require(re.fullmatch(r'groovely:\$2y\$\d\d\$[./A-Za-z0-9]{53}', password.read_text().strip()),
                "Expected the original Groovely password file.")
        require(not (state.stat().st_mode & 0o077), "Deployment folder must be private (700).")
        paths = sorted({n.split('/')[0] for n in release.REQUIRED})
        for name in release.REQUIRED:
            item = web / name
            require(item.is_file() and not item.is_symlink() and not item.parent.is_symlink(),
                    "Missing " + name + ". Check the GitHub deployment first.")
        for name in (game, state/"sessions", state/"entry.html", web/"gate.php"):
            require(not name.exists() and not name.is_symlink(), "Existing login files. No changes made.")
        rules = session_rules(auth.read_text())
        release.private_site()
        old_mode = stat.S_IMODE(password.stat().st_mode)
        work = Path(work)
        shutil.copy2(auth, work / "previous")
        shutil.copy2(receiver, work / "receiver")
        (work / "rules").write_text(rules)
        (work / "rules").chmod(0o644)
        shutil.copyfile(RECEIVER, work / "receive.py")
        moved = []
        try:
            game.mkdir()
            (state / "sessions").mkdir()
            shutil.copyfile(HERE / "entry.html", state / "entry.html")
            shutil.copyfile(HERE / "gate.php", web / "gate.php")
            (web / "gate.php").chmod(0o644)
            # Remove game files from the web root before switching off Basic auth.
            for name in paths:
                os.replace(web / name, game / name)
                moved.append(name)
            os.replace(work / "receive.py", receiver)
            password.chmod(0o600)
            os.replace(work / "rules", auth)
            verify(state)
        except BaseException:
            password.chmod(old_mode)
            os.replace(work / "previous", auth)
            os.replace(work / "receiver", receiver)
            for name in reversed(moved):
                os.replace(game / name, web / name)
            (web / "gate.php").unlink(missing_ok=True)
            (state / "entry.html").unlink(missing_ok=True)
            if game.exists():
                game.rmdir()
            if (state / "sessions").exists():
                shutil.rmtree(state / "sessions")
            print("Restored the original password prompt.")
            raise
    print("Groovely login enabled. Use your existing game password as the access code.")


if __name__ == "__main__":
    activate(Path.home())
