"""Run the packaged desktop with a disposable home and no provider accounts."""
import json
import os
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

windows = sys.platform == "win32"
default = Path("target/portable/Anicode") / ("Anicode.exe" if windows else "anicode")
program = Path(sys.argv[1] if len(sys.argv) > 1 else default).resolve()
assert program.is_file()
with tempfile.TemporaryDirectory(prefix="anic-check-", ignore_cleanup_errors=True) as sandbox:
    home = Path(sandbox)
    allowed = {
        "SYSTEMROOT", "SYSTEMDRIVE", "COMSPEC", "PATHEXT", "PROGRAMFILES", "PROGRAMFILES(X86)",
        "WINDIR", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS", "USERNAME", "COMPUTERNAME",
        "PROGRAMDATA",
    }
    if not windows:
        allowed = {
            "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR", "XDG_SESSION_TYPE",
            "DBUS_SESSION_BUS_ADDRESS", "GDK_BACKEND", "LANG", "LC_ALL", "XDG_DATA_DIRS",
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
        TMPDIR=sandbox, XDG_DATA_HOME=str(home / "local"),
    )
    system_path = (
        [str(Path(env["SYSTEMROOT"]) / "System32"), env["SYSTEMROOT"]]
        if windows else ["/usr/bin", "/bin"]
    )
    env["PATH"] = os.pathsep.join([str(program.parent / "runtime"), *system_path])
    if sys.platform == "linux":
        # Exercise the complete authenticated plugin RPC without fetching anything.
        cli = home / "bin" / "claude"
        cli.parent.mkdir()
        cli.write_text("""#!/bin/sh
set -eu
case "$*" in
  --version|-v) echo '2.1.358 (Claude Code)' ;;
  "auth status"*) echo '{"loggedIn":false}'; exit 1 ;;
  "plugin marketplace list --json") echo '[{"name":"ponytail","url":"https://github.com/DietrichGebert/ponytail.git"}]' ;;
  "plugin install ponytail@ponytail") touch "$CLAUDE_CONFIG_DIR/smoke-installed" ;;
  "plugin list --json")
    if test -e "$CLAUDE_CONFIG_DIR/smoke-installed"; then
      echo '[{"scope":"user","id":"ponytail@ponytail"}]'
    else
      echo '[{"scope":"user","id":"demo@anicode-smoke"}]'
    fi ;;
  *) exit 1 ;;
esac
""")
        cli.chmod(0o700)
        env["PATH"] = str(cli.parent) + os.pathsep + env["PATH"]
        # Probe the real terminal child, including through the private WebKit launcher.
        probe = home / "terminal-probe"
        probe.write_text("""#!/bin/sh
set -eu
grep '^NoNewPrivs:' /proc/self/status > "$HOME/terminal-status"
cat /proc/self/uid_map > "$HOME/terminal-uids"
readlink /proc/self/ns/mnt > "$HOME/terminal-mount"
exec /bin/sh
""")
        probe.chmod(0o700)
        env["T3CODE_TERMINAL_SHELL"] = str(probe)
    proc = subprocess.Popen(
        [str(program), "--smoke-test"], cwd=sandbox, env=env,
        creationflags=subprocess.CREATE_NO_WINDOW if windows else 0,
    )
    try:
        status = proc.wait(timeout=180)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()
        raise
    # A Linux launcher may run the desktop as a child with a different PID.
    profile = next(home.glob("Anicode-Test-*"), home / f"Anicode-Test-{proc.pid}")
    last = profile / "step.txt"
    assert status == 0, f"Desktop exited with {status} at {last.read_text() if last.exists() else 'startup'}"
    assert (profile / "window.json").is_file()
    if sys.platform == "linux":
        status_line = next(line for line in Path("/proc/self/status").read_text().splitlines()
                           if line.startswith("NoNewPrivs:"))
        assert (home / "terminal-status").read_text().strip() == status_line
        assert (home / "terminal-uids").read_text() == Path("/proc/self/uid_map").read_text()
        assert (home / "terminal-mount").read_text().strip() == os.readlink("/proc/self/ns/mnt")
        assert (profile / "providers/claude/smoke-installed").exists()
        print("Terminal matches launcher user and mount namespaces,", status_line)
    settings = json.loads((profile / "data/userdata/settings.json").read_text(encoding="utf-8"))
    replacement = "# Rules\n    Keep spacing.\n\nExtra notes 🐦"
    for key in ["claudeSystemPrompt", "codexDeveloperPrompt"]:
        assert settings[key] == replacement
        assert settings[key + "ReplacedAt"] > 0
    assert "Second line" not in json.dumps(settings)
    assert settings["promptFollowThrough"] is False
    for name in ["data", "providers/codex", "providers/claude", "WebView2" if windows else "WebKit"]:
        assert (profile / name).is_dir(), name
    for name in (".t3", "codex", "claude"):
        assert not list((home / name).iterdir()), name
    assert not (home / "local" / ("Anicode" if windows else "anicode")).exists()
    port = int((profile / "port").read_text())
    with socket.socket() as sock:
        sock.settimeout(2)
        assert sock.connect_ex(("127.0.0.1", port)) != 0, "Service still running"
    print("Anicode onboarding, chat, terminal, usage, prompt replacement and persistence, browser profile creation, logo, glass, profile isolation and shutdown passed.")
