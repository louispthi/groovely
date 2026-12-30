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
ALLOWED = re.compile(r"(?:index\.html|manifest\.webmanifest|[a-zA-Z0-9_-]+\.(?:css|js|png))")
REQUIRED = {"index.html", "manifest.webmanifest", "style.css", "icon.png",
            "app.js", "spotify.js", "game.js",
            "entry.js", "entry.css", "record.js", "type.css", "years.js", "wikidata.js"}
# Installed receivers validate the original filenames and cannot delete files.
# Send zero bytes for retired assets only on the wire. Fresh installs omit them.
RETIRED = {"demo.js", *(f"Samples/{n}.m4a" for n in range(12))}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def validate(names):
    require(REQUIRED <= set(names), "Incomplete site")
    require(len(names) == len(set(names)) <= 256, "Duplicate or excessive files")
    require(all(ALLOWED.fullmatch(n) and n not in RETIRED for n in names), "Unexpected site file")


def pack(commit, *, update=False):
    require(re.fullmatch(r"[0-9a-f]{40}", commit), "Expected full commit SHA")
    paths = subprocess.check_output(["git", "ls-files", "-z", "--", "public"])
    names = [p.decode().removeprefix("public/") for p in paths.split(b'\0') if p]
    validate(names)
    require(set(names) == REQUIRED, "Only declared game assets can be published")
    data = {}
    for name in names:
        path = Path("public", name)
        require(path.is_file() and not path.is_symlink() and not path.parent.is_symlink(), "Not a regular file")
        data[name] = path.read_bytes()
        require(data[name], "Empty game asset: " + name)
    # Optional public app identifier, only included in the authenticated game page.
    client_id = os.environ.get("SPOTIFY_CLIENT_ID", "").strip()
    if client_id:
        require(re.fullmatch(r"[a-zA-Z0-9]{32}", client_id), "Invalid Spotify Client ID")
        marker = b'<meta name="spotify-client-id" content="">'
        require(data["index.html"].count(marker) == 1, "Missing Spotify configuration")
        data["index.html"] = data["index.html"].replace(marker, marker.replace(b'""', b'"'+client_id.encode()+b'"'))
    # Bust the web page's stylesheet and ES module caches together.
    for name, refs in {"index.html": ("style.css", "app.js"),
                       "app.js": ("./spotify.js", "./game.js"),
                       "spotify.js": ("./years.js",),
                       "years.js": ("./wikidata.js",)}.items():
        for ref in refs:
            data[name] = data[name].replace(ref.encode(), (ref+"?v="+commit[:12]).encode())
    if update:
        data.update(dict.fromkeys(sorted(RETIRED), b''))
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as archive:
        for name, content in data.items():
            archive.writestr(name, content)
    require(output.tell() <= MAX_BYTES, "Release exceeds size limit")
    return output.getvalue()


def private_site(gated=False):
    for path in ("/", "/app.js", "/spotify.js"):
        args = ["curl", "-q", "-sS", "--max-time", "15", "-o", "/dev/null", "-w", "%{http_code}"]
        if gated:
            args += ["-D", "-"]
        result = subprocess.check_output(args + [SITE+path])
        expected = b"200" if gated and path == "/" else b"401"
        require(result.endswith(expected), "Expected HTTPS protection at " + path)
        if gated:
            require(b"www-authenticate:" not in result.lower(), "Unexpected browser password prompt")
            if path == "/":
                require(b"x-groovely: login" in result.lower(), "Missing login screen")


def publish(root, files, work, gated=False):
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
    private_site(gated)
    replaced = []
    try:
        for name in sorted(files, key=lambda n: (n == "index.html", n == "app.js", n)):
            os.replace(staged / name, root / name)
            replaced.append(name)
        for name in files:
            require((root / name).read_bytes() == files[name], "Content verification failed")
        private_site(gated)
    except Exception:
        for name in reversed(replaced):
            if (old / name).exists():
                os.replace(old / name, root / name)
            else:
                (root / name).unlink()
        raise


def receive(home, stream):
    state = home / ".groovely-deploy"
    require(state.is_dir() and not state.is_symlink(), "Missing deployment directory")
    raw = stream.read(MAX_BYTES+1)
    require(len(raw) <= MAX_BYTES, "Upload too large")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names = z.namelist()
        require(len(names) == len(set(names)), "Duplicate files")
        validate([name for name in names if name not in RETIRED])
        for info in z.infolist():
            mode = stat.S_IFMT(info.external_attr >> 16)
            require(mode in (0, stat.S_IFREG) and info.compress_type == zipfile.ZIP_STORED,
                    "Expected uncompressed regular files")
            if info.filename in RETIRED:
                require(info.file_size == 0, "Retired asset must be empty")
        files = {name:z.read(name) for name in names if name not in RETIRED}
    with (state / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        web = home / "groovely"
        gated = (state / "game").exists()
        root = state / "game" if gated else web
        require(all(d.is_dir() and not d.is_symlink() for d in (web, root)),
                "Install Groovely first. Symlink directories not supported")
        auth = web / ".htaccess"
        require(auth.is_file() and not auth.is_symlink() and (home / ".groovely-passwd").is_file(),
                "Groovely password protection missing")
        rules = auth.read_text()
        if gated:
            require("# Groovely session gate" in rules and (web / "gate.php").is_file(),
                    "Session protection missing")
        else:
            require('AuthName "Groovely"' in rules and 'Require valid-user' in rules,
                    "Basic authentication missing")
        with tempfile.TemporaryDirectory(dir=state) as work:
            publish(root, files, Path(work), gated)
    print(f"Verified {len(files)} files and HTTPS authentication.")


if __name__ == "__main__":
    if sys.argv[1:] == ["receive"]:
        require(os.environ.get("SSH_ORIGINAL_COMMAND") == "groovely-update", "Unsupported command")
        receive(Path.home(), sys.stdin.buffer)
    elif len(sys.argv) == 3 and sys.argv[1] in ("pack", "pack-update"):
        sys.stdout.buffer.write(pack(sys.argv[2], update=sys.argv[1] == 'pack-update'))
    else:
        raise SystemExit("Use pack COMMIT or receive")
