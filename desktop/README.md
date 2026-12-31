# X Tracker — Tauri v2 Windows 11 Desktop Host

This directory contains the complete, permanent **Tauri v2** desktop application configuration for X Tracker.

## Structure

- `src-tauri/Cargo.toml` — Rust crate config (`tauri` v2, `tray-icon`, `autostart`, `single-instance`, `serde`, `serde_json`, `windows-sys`).
- `src-tauri/build.rs` — Standard Tauri v2 build script.
- `src-tauri/tauri.conf.json` — Product metadata (`X Tracker`, `com.xtracker.app`), frameless transparent window (`360×540`, min `290×360`, `alwaysOnTop: false`), CSP, and NSIS/MSI bundling.
- `src-tauri/capabilities/default.json` — Minimal least-privilege permissions (`window:start-dragging`, `show`, `hide`, `set-focus`, `set-skip-taskbar`, `event`, `autostart`).
- `src-tauri/src/windows_desktop.rs` — Multi-monitor work-area checks, `Progman`/`SHELLDLL_DefView` discovery (Windows 10/11 23H2 & 24H2+), `GWLP_HWNDPARENT` + `GWLP_WNDPROC` subclass (`WM_WINDOWPOSCHANGING` → `HWND_BOTTOM`, `WM_DISPLAYCHANGE`, `WM_DPICHANGED`, `WM_POWERBROADCAST`), hidden top-level `WS_POPUP` `TaskbarCreated` watcher, proper `Standard` mode restoration, and debounced atomic `window_state.json` persistence.
- `src-tauri/src/lib.rs` — System tray, close-to-tray, single-instance reopen, native `start_widget_drag`, placement/autostart commands, and debounced geometry persistence.
- `src-tauri/icons/` — `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.png`, and multi-size Windows `icon.ico`.

X Tracker currently runs standalone with local storage — no Google Sign-In or OAuth credentials are required. See the root **`README.md`** section **How to Build the Application** for prerequisites and one-command packaging via `build-windows.bat`.
