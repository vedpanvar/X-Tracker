# X Tracker — Tauri v2 Windows 11 Desktop Host

This directory contains the complete, permanent **Tauri v2** desktop application configuration for X Tracker.

## Structure

- `src-tauri/Cargo.toml` — Rust crate config (`tauri` v2, `tray-icon`, `autostart`, `opener`, `single-instance`, `sha2`, `ureq`, `windows-sys`).
- `src-tauri/tauri.conf.json` — Product metadata (`X Tracker`, `com.xtracker.app`), frameless transparent window (`360×540`, min `290×360`, `alwaysOnTop: false`), CSP, and NSIS/MSI bundling.
- `src-tauri/capabilities/default.json` — Minimal least-privilege permissions (`window:start-dragging`, `show`, `hide`, `set-focus`, `set-skip-taskbar`, `event`, `autostart`).
- `src-tauri/src/windows_desktop.rs` — Multi-monitor work-area checks, `Progman`/`SHELLDLL_DefView` discovery (Windows 10/11 23H2 & 24H2+), `GWLP_HWNDPARENT` + `GWLP_WNDPROC` subclass (`WM_WINDOWPOSCHANGING` → `HWND_BOTTOM`, `WM_DISPLAYCHANGE`, `WM_DPICHANGED`, `WM_POWERBROADCAST`), hidden top-level `WS_POPUP` `TaskbarCreated` watcher, proper `Standard` mode restoration, and debounced atomic `window_state.json` persistence.
- `src-tauri/src/oauth_loopback.rs` — RFC 8252 OAuth 2.0 Authorization Code + PKCE (`S256`) flow in the external default browser with dynamic `127.0.0.1:0` loopback port, constant-time `state` check, active cancel support, Rust-only embedded Google Cloud `installed` client JSON (never exposed to frontend JS or logs), and zero disk token storage.
- `src-tauri/src/lib.rs` — System tray, close-to-tray, single-instance reopen, native `start_widget_drag`, `desktop_cancel_google_oauth`, and debounced geometry persistence.
- `src-tauri/icons/` — `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.png`, and multi-size Windows `icon.ico`.

See the root **`README.md`** section **Building X Tracker for Windows** for prerequisites, Google Cloud OAuth setup, and one-click packaging via `build-windows.bat`.
