"""Open an independent Blender editing session and locate its local bridge."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import tempfile
import time

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
LAB = REPO / ".proving-ground" / "blender-live-artist"
PROJECT = hashlib.sha256(os.path.normcase(str(REPO)).encode()).hexdigest()[:20]
PRIVATE = Path(tempfile.gettempdir()) / ("dfo-artist-" + PROJECT)


def current():
    try:
        return json.loads((PRIVATE / "current.json").read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise ValueError("Open a Blender Live Artist session with Start-Artist.ps1") from exc


def request(endpoint, tool, args, *, timeout=110):
    packet = json.dumps(dict(token=endpoint["token"], tool=tool, arguments=args)).encode() + b"\n"
    with socket.create_connection(("127.0.0.1", endpoint["port"]), timeout=min(timeout, 3)) as conn:
        conn.settimeout(timeout)
        try:
            conn.sendall(packet)
            with conn.makefile("rb") as stream:
                line = stream.readline(96 * 1024 * 1024)
        except OSError as exc:
            raise ConnectionError("Lost the Blender reply. Inspect state before retrying the operation.") from exc
    if not line.endswith(b"\n"):
        raise ValueError("Blender disconnected during the operation. Inspect state before retrying.")
    response = json.loads(line)
    if not response.get("ok"):
        raise ValueError(response.get("error", "Blender rejected the operation"))
    return response["result"]


def executable():
    if os.getenv("BLENDER_PATH"):
        return Path(os.environ["BLENDER_PATH"]).resolve(strict=True)
    found = shutil.which("blender")
    if found:
        return Path(found)
    return Path(os.environ.get("ProgramFiles", "C:/Program Files")) / "Blender Foundation/Blender 5.2/blender.exe"


def start(source, *, script=None):
    binary = executable()
    if not binary.is_file():
        raise FileNotFoundError("Set BLENDER_PATH to the installed blender executable")
    paths = []
    if source:
        if str(source).startswith(("//", "\\\\")):
            raise ValueError("Choose a local .blend source")
        source = Path(source).resolve(strict=True)
        if str(source).startswith(("//", "\\\\")) or not source.is_file() or source.suffix.lower() != ".blend":
            raise ValueError("Choose a .blend source")
        paths.append(str(source))
    LAB.mkdir(parents=True, exist_ok=True)
    PRIVATE.mkdir(mode=0o700, exist_ok=True)
    workspace = Path(tempfile.mkdtemp(prefix="session-", dir=LAB))
    with socket.socket() as reserve:
        reserve.bind(("127.0.0.1", 0))
        port = reserve.getsockname()[1]
    endpoint = dict(port=port, token=secrets.token_urlsafe(36), workspace=str(workspace))
    env = dict(os.environ, DFO_ARTIST_WORKSPACE=str(workspace), DFO_ARTIST_PORT=str(port),
               DFO_ARTIST_TOKEN=endpoint["token"])
    env.pop("DFO_ARTIST_SCRIPT", None)
    if script:
        env["DFO_ARTIST_SCRIPT"] = str(Path(script).resolve(strict=True))
    # Keep preferences, backups and startup state private to the artist session.
    config = workspace / "blender-config"
    config.mkdir()
    env["BLENDER_USER_CONFIG"] = str(config)
    log = workspace / "blender.log"
    with log.open("wb") as output:
        process = subprocess.Popen([str(binary), "--factory-startup", "--disable-autoexec", *paths,
                                    "--python-exit-code", "1", "--python", str(HERE / "bootstrap.py")],
                                   cwd=REPO, env=env, stdin=subprocess.DEVNULL, stdout=output,
                                   stderr=subprocess.STDOUT, close_fds=True)
    endpoint["pid"] = process.pid
    deadline = time.monotonic() + 60
    try:
        while (remaining := deadline - time.monotonic()) > 0:
            if process.poll() is not None:
                raise RuntimeError(f"Blender exited during startup. See {log}")
            try:
                info = request(endpoint, "ping", {}, timeout=min(remaining, 2))
            except OSError:
                time.sleep(.25)
                continue
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", delete=False, dir=PRIVATE) as out:
                json.dump(endpoint, out)
            try:
                os.replace(out.name, PRIVATE / "current.json")
            finally:
                Path(out.name).unlink(missing_ok=True)
            return dict(workspace=str(workspace), pid=process.pid, _connection=endpoint, **info)
        raise RuntimeError(f"Blender did not become ready in 60 seconds. See {log}")
    except BaseException:
        # The launcher owns this new process until it publishes a usable session.
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", nargs="?")
    parser.add_argument("--script", help="Trusted local Python to run on the new working copy")
    args = parser.parse_args()
    info = start(args.source, script=args.script)
    info.pop("_connection")
    print(json.dumps(info, ensure_ascii=True))
