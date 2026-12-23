"""Run the packaged desktop in a disposable Windows environment without real accounts."""
import os
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

program = Path(sys.argv[1] if len(sys.argv) > 1 else "target/portable/Anicode/Anicode.exe").resolve()
assert program.is_file()
with tempfile.TemporaryDirectory(prefix="anic-check-", ignore_cleanup_errors=True) as sandbox:
    home = Path(sandbox)
    allowed = {
        "SYSTEMROOT", "SYSTEMDRIVE", "COMSPEC", "PATHEXT", "PROGRAMFILES", "PROGRAMFILES(X86)",
        "WINDIR", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS", "USERNAME", "COMPUTERNAME",
        "PROGRAMDATA",
    }
    env = {k: v for k, v in os.environ.items() if k.upper() in allowed}
    for name in ("local", "appdata", "codex", "claude", ".t3"):
        (home / name).mkdir()
    # A real desktop launch must ignore parent T3/CLI home overrides.
    env.update(
        USERPROFILE=sandbox, HOME=sandbox, TEMP=sandbox, TMP=sandbox,
        APPDATA=str(home / "appdata"), LOCALAPPDATA=str(home / "local"),
        CODEX_HOME=str(home / "codex"), CLAUDE_CONFIG_DIR=str(home / "claude"),
        T3CODE_HOME=str(home / ".t3"), T3CODE_TELEMETRY_ENABLED="false",
        PATH=os.pathsep.join([str(program.parent / "runtime"), str(Path(env["SYSTEMROOT"]) / "System32"), env["SYSTEMROOT"]]),
    )
    proc = subprocess.Popen(
        [str(program), "--smoke-test"], cwd=sandbox, env=env, creationflags=subprocess.CREATE_NO_WINDOW
    )
    profile = home / f"Anicode-Test-{proc.pid}"
    try:
        status = proc.wait(timeout=180)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()
        raise
    last = profile / "step.txt"
    assert status == 0, f"Desktop exited with {status} at {last.read_text() if last.exists() else 'startup'}"
    assert (profile / "window.json").is_file()
    for name in ["data", "providers/codex", "providers/claude", "WebView2"]:
        assert (profile / name).is_dir(), name
    for name in (".t3", "codex", "claude"):
        assert not list((home / name).iterdir()), name
    assert not (home / "local/Anicode").exists()
    port = int((profile / "port").read_text())
    with socket.socket() as sock:
        sock.settimeout(2)
        assert sock.connect_ex(("127.0.0.1", port)) != 0, "Service still running"
    print("Anicode onboarding, chat, terminal, usage, browser profile creation, logo, glass, Windows group, profile isolation and shutdown passed.")
