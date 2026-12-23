# Anicode for Windows x64

Run **Anicode-Setup-x64.exe** to install for your Windows user. Setup creates a Start menu entry and offers a desktop shortcut. If WebView2 is missing, the included Microsoft bootstrapper needs internet access. Close any open Anicode window before switching versions. Uninstall through Windows Settings to remove the installed program and keep your profile.

For portable use, extract **Anicode-Windows-x64.zip** and run **Anicode.exe**. Keep the runtime directory and WebView2Loader.dll beside it. Both builds use the same Anicode profile.

## Your first session

Choose **Start without an agent** to explore the interface, or set up a provider. Use **Add project** to choose a folder. You can also start the app with a local folder argument when no other Anicode window is open.

Anicode starts with a fresh profile under `%LOCALAPPDATA%\Anicode`. Its local service, WebView2 storage and default Codex and Claude configuration directories live there. It does not copy T3's projects, credentials, chats or preferences. Use **Settings → Providers** to add and sign into separate accounts. The CLI may open your regular browser for sign-in. Select the intended account and check its identity before adding the next one.

In **Settings → Threads → Usage limits**, **Switch accounts at usage limits** allows the next available account on the same provider and model to receive the thread context. Only enable this for accounts you want to share that context with. Additional accounts created by the provider wizard use unique directories under `~/.codex-t3/accounts` and `~/.claude-t3/accounts`.

The integrated caption keeps the workspace in a single row. Drag empty header space to move the window. Double-click there to maximize or restore it. F11 toggles fullscreen. Ctrl plus, minus and zero change or reset zoom.

## Browsing and appearance

Use **Settings → Browser → Add profile** for a blank browser profile. Use **Open links in → Anicode** for chat and terminal links. Ctrl-click still opens your system browser. The local browser service handles profile storage, zoom, appearance and viewport settings. Electron's cookie import and recording input overlays are unavailable. Browser profiles are independent of Codex and Claude sign-ins.

The frosted surfaces follow your current theme. Set glass opacity to 100% in Appearance to turn off blur. Anicode and its shortcuts share one Windows taskbar identity. An outer Windows job groups the host with child processes, including WebView2 and the local service. Task Manager can show separate helper executables, especially in Details.

## Account usage

Click the chart in the sidebar footer to view each account's email, plan, usage bars and reset times. The eye button hides identities. Broadcast mode always hides them. A refresh asks the connected providers to update their readings. Some report only a weekly or monthly limit, and some require usage access. The display uses each provider's actual windows.

Choose **Full usage → Limits** to switch between individual accounts and pooled totals.

## Implementation and scope

The Rust host manages the native window, taskbar icon, local service lifetime, startup pairing, project activation, links, folder dialogs, profile and window state. The desktop-only Vite configuration builds T3's existing React components for this host. T3's TypeScript local service runs on loopback. The browser panel uses the server browser.

This is a partial Rust port. Electron-specific SSH and WSL management, native preview controls, the global screenshot shortcut, tray integration and automatic updates are not included. Close the app after active work has finished. The host shuts down its local service on exit. This build is unsigned.

## Rebuild from the source tree

Install the workspace dependencies with the package manager in the root package.json. On Windows x64, use Rust with a Windows resource compiler, the workspace Node toolchain and WebView2. The tested GNU build uses windres and the x64 WebView2Loader.dll from the version of webview2-com-sys in Cargo.lock.

1. In `apps/desktop-rust`, run `vp pack` to build the Windows service into `target/service`. To check installer recovery, run `vp test run --config ../desktop-rust/vite.config.ts src/provider/VendorCliInstallation.test.ts` from `apps/server`.
2. In `apps/web`, run `vp build --config ../desktop-rust/desktop.vite.ts`. The output goes to `apps/desktop-rust/target/client`.
3. In `apps/desktop-rust`, run `cargo test --release --locked`, `cargo clippy --release --locked --all-targets -- -D warnings` and `cargo build --release --locked`. Put the WebView2 loader directory on PATH for GNU test executables.
4. Set `ANICODE_WEBVIEW_LOADER` to the absolute path of the x64 DLL for a dynamically linked build. Run `node stage.mjs` with a clean `target/portable/Anicode` folder. If the SVG changes, run `node brand/render.mjs` before building Rust.
5. Copy README.md to the staged Anicode folder and include the dependency licenses. Run `py smoke.py` for the isolated Windows integration test.
6. To build setup, save Microsoft's signed Evergreen WebView2 bootstrapper as `target/MicrosoftEdgeWebview2Setup.exe`, verify its Authenticode signature and compile `setup.iss` with Inno Setup 7. The installer is written to `target/Anicode-Setup-x64.exe`.

## Runtime setup

Anicode reuses available Codex and Claude executables with separate sign-ins. Its Windows installer checks for a usable executable on each retry and rechecks the version if a vendor exits with an error. Anicode searches its own Codex release directory as well as the vendor install locations. If a retry still fails, use the binary path in **Settings → Providers** to select an existing CLI.

The application includes code from T3 Code. Its license is in `runtime/T3-LICENSE.txt`. The Node license and client notices are in `runtime/Node-LICENSE.txt` and `runtime/dist/client/third-party-licenses.json`.
