"""Pack on GitHub. Receive via a dedicated SSH forced command on N0C."""
import fcntl
import io
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import zipfile

SITE = "https://groovely.louispthibault.ca"
MAX_BYTES = 32 * 1024 * 1024
ALLOWED = re.compile(r"(?:index\.html|manifest\.webmanifest|[a-zA-Z0-9_-]+\.(?:css|js|png)|Samples/[0-9]+\.m4a)")
REQUIRED = {"index.html", "manifest.webmanifest", "style.css", "icon.png",
            "app.js", "spotify.js", "demo.js", "game.js",
            *(f"Samples/{n}.m4a" for n in range(12))}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def validate(names):
    require(REQUIRED <= set(names), "Incomplete site")
    require(len(names) == len(set(names)) <= 256, "Duplicate or excessive files")
    require(all(ALLOWED.fullmatch(n) for n in names), "Unexpected site file")


def pack(commit):
    require(re.fullmatch(r"[0-9a-f]{40}", commit), "Expected full commit SHA")
    paths = subprocess.check_output(["git", "ls-files", "-z", "--", "public"])
    names = [p.decode().removeprefix("public/") for p in paths.split(b'\0') if p]
    validate(names)
    data = {}
    for name in names:
        path = Path("public", name)
        require(path.is_file() and not path.is_symlink() and not path.parent.is_symlink(), "Not a regular file")
        data[name] = path.read_bytes()
    # Bust the web page's stylesheet and ES module caches together.
    for name, refs in {"index.html": ("style.css", "app.js"),
                       "app.js": ("./spotify.js", "./game.js", "./demo.js")}.items():
        for ref in refs:
            data[name] = data[name].replace(ref.encode(), (ref+"?v="+commit[:12]).encode())
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as archive:
        for name, content in data.items():
            archive.writestr(name, content)
    require(output.tell() <= MAX_BYTES, "Release exceeds size limit")
    return output.getvalue()


def private_site():
    for path in ("/", "/app.js", "/Samples/0.m4a"):
        code = subprocess.check_output(["curl", "-q", "-sS", "--max-time", "15",
                                        "-o", "/dev/null", "-w", "%{http_code}", SITE+path])
        require(code == b"401", "Expected HTTPS password protection at "+path)


def publish(root, files, work):
    # A temporary sibling keeps unfinished files out of the site and on the same volume.
    staged, old = work / "new", work / "old"
    for name in files:
        dest = root / name
        require(not dest.is_symlink() and (not dest.exists() or dest.is_file()), "Unsafe destination")
        tmp = staged / name
        tmp.parent.mkdir(exist_ok=True, parents=True)
        tmp.write_bytes(files[name])
        tmp.chmod(0o644)
        if dest.exists():
            backup = old / name
            backup.parent.mkdir(exist_ok=True, parents=True)
            shutil.copy2(dest, backup)
    private_site()
    replaced = []
    try:
        for name in sorted(files, key=lambda n: (n == "index.html", n == "app.js", n)):
            os.replace(staged / name, root / name)
            replaced.append(name)
        for name in files:
            require((root / name).read_bytes() == files[name], "Content verification failed")
        private_site()
    except Exception:
        for name in reversed(replaced):
            if (old / name).exists():
                os.replace(old / name, root / name)
            else:
                (root / name).unlink()
        raise


def receive(home, stream):
    root, state = home / "groovely", home / ".groovely-deploy"
    require(all(d.is_dir() and not d.is_symlink() for d in (root, root / "Samples", state)),
            "Install Groovely first. Symlink directories not supported")
    auth = root / ".htaccess"
    require(auth.is_file() and not auth.is_symlink() and
            'AuthName "Groovely"' in auth.read_text() and
            'Require valid-user' in auth.read_text() and (home / ".groovely-passwd").is_file(),
            "Groovely password protection missing")
    raw = stream.read(MAX_BYTES+1)
    require(len(raw) <= MAX_BYTES, "Upload too large")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        validate(z.namelist())
        for info in z.infolist():
            mode = stat.S_IFMT(info.external_attr >> 16)
            require(mode in (0, stat.S_IFREG) and info.compress_type == zipfile.ZIP_STORED,
                    "Expected uncompressed regular files")
        files = {name:z.read(name) for name in z.namelist()}
    with (state / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        with tempfile.TemporaryDirectory(dir=state) as work:
            publish(root, files, Path(work))
    print(f"Verified {len(files)} files and HTTPS authentication.")


if __name__ == "__main__":
    if sys.argv[1:] == ["receive"]:
        require(os.environ.get("SSH_ORIGINAL_COMMAND") == "groovely-update", "Unsupported command")
        receive(Path.home(), sys.stdin.buffer)
    elif len(sys.argv) == 3 and sys.argv[1] == "pack":
        sys.stdout.buffer.write(pack(sys.argv[2]))
    else:
        raise SystemExit("Use pack COMMIT or receive")
