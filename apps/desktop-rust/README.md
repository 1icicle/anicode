# Anicode desktop

## Linux x64

Anicode uses GTK 3 and WebKitGTK 4.1 on Wayland and X11. On Arch or CachyOS the runtime package is `webkit2gtk-4.1`. Use a build made for your distribution's glibc and GTK libraries.

Extract **Anicode-Linux-x64.tar.gz**. In the extracted **Anicode** directory, run `./anicode` for a portable launch or `./install.sh` for a per-user installation. The installer creates a menu entry and `~/.local/bin/anicode`. You can run `anicode ~/Projects/example` to open a folder when the app is closed. The application includes Node and its native modules.

The Linux profile lives under `$XDG_DATA_HOME/anicode` (normally `~/.local/share/anicode`). Close Anicode before upgrading. Rerun the installer to replace the application and keep your profile. To uninstall, remove `~/.local/opt/anicode`, `~/.local/bin/anicode`, and the `applications/anicode.desktop` and `icons/hicolor/256x256/apps/anicode.png` files in your XDG data directory.

### Build on Linux

Install Rust with Cargo, a C toolchain, pkg-config, GTK 3, WebKitGTK 4.1, Python 3, Node 26.15.1 and pnpm 12.26.0. Arch build packages include `base-devel rust webkit2gtk-4.1`. Use the official Node tarball or set `ANICODE_NODE_LICENSE` to the matching Node license file if your distribution stores it elsewhere.

From the repository root, install the projects included in this fork. The upstream lockfile also lists apps absent from this tree.

```sh
pnpm --filter anicode --filter './apps/*...' --filter './scripts...' --filter './packages/*' install --frozen-lockfile
pnpm test
pnpm run package:linux
```

The packaging command runs an isolated desktop test in a graphical session and writes `apps/desktop-rust/target/Anicode-Linux-x64.tar.gz`. For a headless build with Xvfb use `GDK_BACKEND=x11 xvfb-run -a pnpm run package:linux`.

On Arch systems without system WebKitGTK, the installer can take `ANICODE_WEBKIT_ROOT` pointing to a trusted, unpacked package tree containing `usr/lib/webkit2gtk-4.1` and its missing dependencies. Set this variable to an absolute path when packaging to test the installed launcher in a temporary home. Update the private copy when the distribution changes or install the system package to use it automatically.

### Linux command permissions

The private WebKit launcher starts the local service as the desktop user. Only the window needs Bubblewrap’s read-only overlay for the WebKit helper paths. Provider tools and integrated terminals inherit the permissions, user mapping and mounts of the launcher. Close and reopen Anicode after upgrading to replace any running service.

**Full access** allows commands and file changes without Anicode approval. Linux file permissions, provider policies and your normal `sudo` authentication still apply. The installer leaves system authorization settings alone.

## Windows x64

Run **Anicode-Setup-x64.exe** to install for your Windows user. Setup creates a Start menu entry and offers a desktop shortcut. If WebView2 is missing, the included Microsoft bootstrapper needs internet access. Close any open Anicode window before switching versions. Uninstall through Windows Settings to remove the installed program and keep your profile.

For portable use, extract **Anicode-Windows-x64.zip** and run **Anicode.exe**. Keep the runtime directory and WebView2Loader.dll beside it. Both builds use the same Anicode profile.

## Your first session

Choose **Start without an agent** to explore the interface, or set up a provider. Use **Add project** to choose a folder. You can also start the app with a local folder argument when no other Anicode window is open.

Anicode keeps its service data, web storage and default Codex and Claude configuration directories in a separate profile. On Windows this is `%LOCALAPPDATA%\Anicode`. It does not copy T3's projects, credentials, chats or preferences. Use **Settings → Providers** to add and sign into separate accounts. The CLI may open your regular browser for sign-in. Select the intended account and check its identity before adding the next one.

In **Settings → Threads → Usage limits**, **Switch accounts at usage limits** allows the next available account on the same provider and model to receive the thread context. Only enable this for accounts you want to share that context with. Additional accounts created by the provider wizard use unique directories under `~/.codex-t3/accounts` and `~/.claude-t3/accounts`.

The integrated caption keeps the workspace in a single row. Drag empty header space to move the window. Double-click there to maximize or restore it. F11 toggles fullscreen. Ctrl plus, minus and zero change or reset zoom.

## Shared prompts

In **Settings → Providers → Shared prompts**, enter a **Claude system prompt** or **Codex developer prompt**. **Import files** and drag-and-drop replace the entire draft. When you select multiple Markdown or UTF-8 text files together, Anicode combines them in selection order. You can import up to 1 MiB at a time. If a file is unreadable, empty or binary, the whole selection is skipped and the draft stays intact.

Review the text and choose **Save prompts**. Anicode stores one plain-text copy per provider on the selected device and applies it to all current and future accounts. The saved copy is independent of the source files. Choose **Clear** and save to restore the provider default. Keep credentials out of these fields and keep instructions within the model's context window.

After a change, your next message in an affected chat starts a fresh provider session. The old messages remain visible in Anicode. The new session receives no previous conversation or summary. Work already running can finish under the previous instructions. Saving identical text keeps the current session. Profiles with prompts saved by an earlier version also start fresh once after upgrading.

Claude uses the custom system prompt in place of the Claude Code preset and any system prompt launch arguments. Anicode includes its tool instructions and disables Claude’s automatic memory while the custom prompt is set. Existing memory files, project instructions and archived chats stay on disk. Codex receives its prompt as developer instructions, including after resuming a chat or compacting it. Provider rules still apply.

**Follow saved instructions without reconfirming** is on by default. It tells both providers to act on clear saved preferences without asking again, including after resuming a session. It only applies where a custom prompt is set. Turn it off and choose **Save prompts** to remove that guidance. Required approvals and decisions missing from your instructions still apply.

## Plugins

Open **Settings → Providers → Plugins** and pick an enabled Claude or Codex account. **Show plugins** lists user-installed plugins. Accounts using the same configuration directory share installations. Install Git and use an up-to-date provider CLI. Only add plugins you trust, since plugin hooks can run commands as your user.

- Select **Install Ponytail** to install [Ponytail](https://github.com/DietrichGebert/ponytail/blob/main/INSTALL.md) from its GitHub marketplace. For Codex, use `/hooks` in the Codex CLI with that account’s `CODEX_HOME` to review its hooks. Start a new chat, then use `/ponytail:ponytail` in Claude or `$ponytail:ponytail` in Codex.
- For another plugin enter `plugin@marketplace`. Include `owner/repository` if its GitHub marketplace has not been added yet. The repository must supply the named marketplace.
- Use **Refresh** to check installation, **Remove** to uninstall, or **Disable** and **Enable** for Claude. Start a new chat after changing plugins. Removal can leave the marketplace and plugin preferences in the account.

## Browsing and appearance

Use **Settings → Browser → Add profile** for a blank browser profile. Use **Open links in → Anicode** for chat and terminal links. Ctrl-click still opens your system browser. The local browser service handles profile storage, zoom, appearance and viewport settings. Electron's cookie import and recording input overlays are unavailable. Browser profiles are independent of Codex and Claude sign-ins.

The frosted surfaces follow your current theme. Set glass opacity to 100% in Appearance to turn off blur. Anicode and its shortcuts share one Windows taskbar identity. An outer Windows job groups the host with child processes, including WebView2 and the local service. Task Manager can show separate helper executables, especially in Details.

## Account usage

Click the chart in the sidebar footer to view each account's email, plan, usage bars and reset times. The eye button hides identities. Broadcast mode always hides them. A refresh asks the connected providers to update their readings. Some report only a weekly or monthly limit, and some require usage access. The display uses each provider's actual windows.

Choose **Full usage → Limits** to switch between individual accounts and pooled totals.

## Implementation and scope

The Rust host manages the native window, taskbar icon, local service lifetime, startup pairing, project activation, links, folder dialogs, profile and window state. The desktop-only Vite configuration builds T3's existing React components for this host. T3's TypeScript local service runs on loopback. The browser panel uses the server browser.

This is a partial Rust port. Electron-specific SSH and WSL management, native preview controls, the global screenshot shortcut, tray integration and automatic updates are not included. Close the app after active work has finished. The host shuts down its local service on exit. This build is unsigned.

## Rebuild on Windows

Install the workspace dependencies with the package manager in the root package.json. On Windows x64, use Rust with a Windows resource compiler, the workspace Node toolchain and WebView2. The tested GNU build uses windres and the x64 WebView2Loader.dll from the version of webview2-com-sys in Cargo.lock.

1. In `apps/desktop-rust`, run `vp pack` to build the Windows service into `target/service`. To check installer recovery, run `vp test run --config ../desktop-rust/vite.config.ts src/provider/VendorCliInstallation.test.ts` from `apps/server`.
2. In `apps/web`, run `vp build --config ../desktop-rust/desktop.vite.ts`. The output goes to `apps/desktop-rust/target/client`.
3. In `apps/desktop-rust`, run `cargo test --release --locked`, `cargo clippy --release --locked --all-targets -- -D warnings` and `cargo build --release --locked`. Put the WebView2 loader directory on PATH for GNU test executables.
4. Set `ANICODE_WEBVIEW_LOADER` to the absolute path of the x64 DLL for a dynamically linked build. Run `node stage.mjs` with a clean `target/portable/Anicode` folder. If the SVG changes, run `node brand/render.mjs` before building Rust.
5. Staging includes the README, Node and T3 licenses and client notices. Run `py smoke.py` for the isolated Windows integration test. Zip the entire staged Anicode directory for portable use.
6. To build setup, save Microsoft's signed Evergreen WebView2 bootstrapper as `target/MicrosoftEdgeWebview2Setup.exe`, verify its Authenticode signature and compile `setup.iss` with Inno Setup 7. The installer is written to `target/Anicode-Setup-x64.exe`.

### Cross-build from Linux x64

Build the service and client as above. With the MinGW-w64 toolchain and the Rust `x86_64-pc-windows-gnu` target installed, use `cargo build --release --locked --target x86_64-pc-windows-gnu` in `apps/desktop-rust`. Set `ANICODE_WINDOWS_NODE` to the official Windows x64 Node executable with its matching LICENSE beside it, `ANICODE_WINDOWS_MODULES` to a directory containing the locked Windows x64 optional native packages, and `ANICODE_WEBVIEW_LOADER` to the x64 loader DLL. Run `node stage.mjs` and package as on Windows. Run the desktop integration test on Windows with WebView2.

## Runtime setup

Anicode reuses available Codex and Claude executables with separate sign-ins. Its Windows installer checks for a usable executable on each retry and rechecks the version if a vendor exits with an error. Anicode searches its own Codex release directory as well as the vendor install locations. If a retry still fails, use the binary path in **Settings → Providers** to select an existing CLI.

The application includes code from T3 Code. Its license is in `runtime/T3-LICENSE.txt`. The Node license and client notices are in `runtime/Node-LICENSE.txt` and `runtime/dist/client/third-party-licenses.json`.
