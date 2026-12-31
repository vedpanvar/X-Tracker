# X Tracker

> **Keep your work in sight. Keep moving forward.**

X Tracker is a lightweight, transparent daily task and progress widget designed to stay visible directly on your Windows 11 desktop. Instead of hiding your tasks inside a browser tab or another app you forget to open, X Tracker keeps today's work right in front of you over your wallpaper.

---

## Why I Built X Tracker

I wanted something that would constantly remain visible on my laptop's desktop—and eventually on my phone's home screen.

I wanted to see my daily tasks at a glance, understand what work remained, track my progress through the day, and get a small nudge of motivation to keep moving towards my goals.

I didn't want another productivity application that I had to remember to open. I wanted my work to stay visible throughout the day.

That's why I started building X Tracker.

---

## What Problem It Solves

Most to-do apps fail for a simple reason: **out of sight, out of mind**. Once a browser tab is closed or an app is minimized, it's easy to lose track of what actually needs to get done today.

X Tracker takes the opposite approach:

- **Always visible on the desktop, never in the way** — it sits on the Windows desktop layer behind regular application windows like your browser, editor, or File Explorer, while staying interactive when you reach your desktop.
- **Minimal visual footprint** — a frameless, transparent card showing just today's date, completion percentage, a slim progress bar, and your task list.
- **Built for daily momentum** — recurring and one-time tasks, priority indicators, daily history, and streaks help turn small check-offs into consistent progress.

---

## Screenshots

### Desktop Widget Preview

A close-up crop of X Tracker running on Windows 11 with a transparent dark surface over a desktop wallpaper:

<p align="center">
  <img src="screenshots/widget-preview.png" alt="X Tracker transparent widget preview showing daily progress and tasks" width="360" />
</p>

### Full Windows 11 Desktop

How X Tracker looks sitting naturally on the desktop alongside shortcuts and wallpaper:

![X Tracker running on a Windows 11 desktop](screenshots/desktop-full.png)

---

## Currently Implemented Features

### Daily Task & Progress Widget
- **Compact frameless desktop widget** with a top drag handle, current day and date, completion percentage, completed/total counter, and a thin progress bar.
- **Task management**: create, edit, and check off recurring daily tasks or one-time date-specific tasks.
- **Priorities & categories**: optional `low`, `medium`, and `high` priorities and task categories (`Engineering`, `Health`, `Learning`, `Work`, `Personal`).
- **History & streaks**: dedicated History view (14-day progress summaries and streaks) and Categories view accessible from the top-right gear menu.
- **Archiving without losing history**: archiving a task hides it going forward while preserving past daily completion records.
- **Appearance controls**: light and dark themes plus adjustable widget opacity.
- **Local storage & export**: tasks, completions, history, and preferences persist locally on your device, with JSON and CSV export options in Settings.

### Windows 11 Desktop Host (Tauri v2)
- **Desktop-layer placement**: Win32 integration (`Progman` / `SHELLDLL_DefView` / `WorkerW` discovery, `GWLP_HWNDPARENT`, and `WM_WINDOWPOSCHANGING` → `HWND_BOTTOM`) keeps the widget anchored to the desktop layer on Windows 10 and Windows 11 (including 24H2+).
- **Shell restart & display recovery**: hidden top-level `WS_POPUP` watcher for `TaskbarCreated` events after `explorer.exe` restarts, plus multi-monitor work-area checks, DPI handling, and sleep/wake recovery.
- **Standard window mode**: toggle between desktop-pinned widget mode and a normal taskbar window from Settings.
- **Native window dragging & geometry persistence**: draggable top handle with debounced atomic saving and restoring of window position and size.
- **System tray, close-to-tray & single instance**: prevents duplicate instances, minimizes to the tray, and lets you quickly show or toggle the widget.
- **Opt-in Windows startup**: optional **Launch X Tracker when Windows starts** toggle (default off) via `tauri-plugin-autostart`, launching the installed executable directly without console windows or batch scripts.

> **Note:** X Tracker currently runs completely standalone using local storage. No account, Google Sign-In, or OAuth configuration is required to use or build the app.

---

## Technologies Used

| Layer | Technologies |
| --- | --- |
| **Frontend UI** | React 19, TypeScript 6, Vite 8, Tailwind CSS 4, Lucide React |
| **Typography** | DM Sans, Plus Jakarta Sans, JetBrains Mono |
| **Desktop Shell** | Tauri v2, Rust (2021 edition), `windows-sys` (Win32 APIs) |
| **Tauri Plugins & Crates** | `tauri-plugin-autostart`, `tauri-plugin-single-instance`, `serde`, `serde_json` |
| **Local Storage** | Browser / WebView2 `localStorage` with JSON and CSV export |
| **Android Widget Starter** *(in development)* | Kotlin, Jetpack Glance (`android/app/widget/DailyProgressWidget.kt`) |
| **Testing & Checks** | Node.js test runner via `tsx`, TypeScript (`tsc --noEmit`) |
| **Windows Packaging** | NSIS installer (primary), optional WiX MSI installer, portable `.exe` |

---

## Current Development Status

| Area | Status | Notes |
| --- | --- | --- |
| **Windows desktop widget** | **Implemented** | Standalone local-storage desktop widget with task management, daily progress, history, streaks, categories, themes, opacity controls, export, tray, single-instance, autostart, desktop-layer pinning, and `build-windows.bat` release pipeline. |
| **Android home-screen widget** | **In development** | Contains a starter Jetpack Glance composable (`android/app/widget/DailyProgressWidget.kt`) and architecture notes in [`android/README.md`](android/README.md). |
| **Cloud sync & accounts** | **Not currently enabled** | Google Sign-In and OAuth have been temporarily removed so X Tracker runs reliably as a standalone local productivity tracker. Cross-device sync is planned for a future release. |

---

## Installation Instructions (Windows)

End users installing a built release **do not** need Node.js, npm, Rust, Cargo, or Visual Studio Build Tools.

1. Build or obtain **`X-Tracker-Setup.exe`** from the `release\` folder (see [How to Build the Application](#how-to-build-the-application)).
2. Run **`X-Tracker-Setup.exe`**.
   - The NSIS installer installs for the current user (no administrator rights required) and creates Start Menu and Desktop shortcuts.
   - If Windows SmartScreen warns about an unsigned local build, click **More info → Run anyway** (only for your own trusted build).
3. Windows 11 includes the required **Microsoft Edge WebView2 Runtime** by default.
4. Optionally enable **Launch X Tracker when Windows starts** under **Settings** or from the system tray menu.

If you prefer not to use an installer, a portable copy is also placed at `release\portable\X-Tracker.exe` after building.

---

## Development Setup

### Prerequisites (Windows 11 Build / Dev Machine)

1. **Node.js LTS** (includes `npm`) — https://nodejs.org/
2. **Rust (`rustup`)** with the default MSVC toolchain — https://rustup.rs/
3. **Visual Studio C++ Build Tools** — https://visualstudio.microsoft.com/visual-cpp-build-tools/
   - Install the **"Desktop development with C++"** workload and the Windows 10/11 SDK.
4. **WebView2 Runtime** — preinstalled on Windows 11.

### Install Dependencies

From the repository root:

```powershell
npm ci
```

### Run Locally

**Web UI preview (browser):**

```powershell
npm run dev
```

**Full Tauri v2 desktop app in development mode:**

```powershell
cd desktop
npx @tauri-apps/cli@2 dev
```

### Checks & Tests

```powershell
npm test                  # Runs frontend unit tests
npm run lint              # Runs TypeScript checks (tsc --noEmit)
npm run build             # Builds production frontend into dist/
```

No OAuth client JSON or external credentials are required to run or build X Tracker.

---

## How to Build the Application

X Tracker includes a single-command Windows release script: [`build-windows.bat`](build-windows.bat).

1. Open **PowerShell** in the project root folder.
2. Run:

```powershell
.\build-windows.bat
```

The script automatically executes these 8 steps and stops immediately if any required step fails:

1. Checks required tools (`node`, `npm`, `rustc`, `cargo`, Visual Studio C++ Build Tools).
2. Verifies `package-lock.json` and installs frontend dependencies cleanly via `npm ci` when missing or out of sync (never uses `--force` or `--legacy-peer-deps`).
3. Runs frontend unit tests (`npm test`).
4. Runs TypeScript type checks (`npm run lint`).
5. Builds the production frontend (`npm run build`).
6. Runs Rust unit tests (`cargo test --manifest-path desktop\src-tauri\Cargo.toml`).
7. Compiles the Tauri v2 release binary and packages the NSIS installer (plus an optional WiX MSI installer if supported).
8. Verifies non-zero file sizes and copies outputs atomically into `release\` without deleting previous successful builds on failure.

### Build Outputs

| File | Description |
| --- | --- |
| `release\X-Tracker-Setup.exe` | Primary Windows NSIS installer |
| `release\X-Tracker.msi` | Optional WiX MSI installer (when supported on the build machine) |
| `release\portable\X-Tracker.exe` | Standalone portable executable (requires WebView2 Runtime) |

---

## Project Architecture & Structure

```text
.
├── android/                        # Starter Android home-screen widget (in development)
│   ├── README.md                   # Android Glance architecture plan
│   └── app/widget/
│       └── DailyProgressWidget.kt  # Jetpack Glance starter composable
├── desktop/                        # Tauri v2 Windows 11 desktop host
│   ├── README.md                   # Desktop host structure & internals
│   └── src-tauri/
│       ├── Cargo.toml              # Rust dependencies & release profile
│       ├── build.rs                # Tauri build script
│       ├── tauri.conf.json         # Window settings, CSP, NSIS/MSI bundling config
│       ├── capabilities/           # Minimal Tauri permission capabilities
│       ├── icons/                  # App and installer icons (PNG & ICO)
│       └── src/
│           ├── main.rs             # Desktop entry point
│           ├── lib.rs              # Tray menu, single-instance, commands & lifecycle
│           └── windows_desktop.rs  # Win32 desktop-layer pinning & geometry persistence
├── screenshots/                    # Real Windows 11 screenshots used in README
│   ├── widget-preview.png          # Cropped widget preview
│   └── desktop-full.png            # Full Windows 11 desktop screenshot
├── shared/                         # Shared domain models, utilities & validation
│   ├── data/sampleData.ts
│   ├── models/types.ts
│   ├── sync/conflictResolution.ts
│   ├── utilities/progressLogic.ts
│   └── validation/
│       └── taskValidation.ts
├── src/                            # React + TypeScript frontend
│   ├── App.tsx
│   ├── main.tsx
│   ├── index.css
│   ├── components/                 # CompactWidget, TaskRow, TaskModal, ProgressRing,
│   │                               # HistoryView, CategoriesView, SettingsView, ErrorBoundary
│   ├── hooks/                      # useDailyProgress
│   └── services/                   # storageService, desktopBridge, backdrops,
│                                   # firebaseClient, firestoreSyncService
├── tests/                          # Unit tests
│   └── dailyProgress.test.ts
├── build-windows.bat               # One-command Windows release builder
├── package.json                    # Frontend scripts & dependencies
├── package-lock.json               # Reproducible npm lockfile
├── tsconfig.json                   # TypeScript configuration
├── vite.config.ts                  # Vite configuration
└── .gitignore                      # Excludes build outputs, .env*, & credential files
```

For deeper platform-specific notes, see [`desktop/README.md`](desktop/README.md) and [`android/README.md`](android/README.md).

---

## Future Roadmap

- [ ] Complete the Android home-screen widget with Jetpack Glance, Room local storage, and background sync.
- [ ] Re-introduce optional account sign-in and cross-device sync between Windows and Android in a future release.
- [ ] Add code signing for Windows release installers to avoid SmartScreen prompts.
- [ ] Continue refining desktop ergonomics, accessibility, and customization options based on daily use.

---

## Repository Hygiene & Security

Before pushing this repository to GitHub, `.gitignore` is configured to exclude:

- Dependencies and build outputs (`node_modules/`, `dist/`, `build/`, `release/`, `desktop/src-tauri/target/`, `desktop/src-tauri/gen/`).
- Local environment files (`.env*`, keeping `.env.example`).
- Credential JSON patterns so private keys or secrets are not accidentally committed.

> **Note:** Check `public/assets/aistudio/` before publishing publicly to make sure only files you intend to share are committed. Never commit private credential files or `.env.local` values.

---

## License

No `LICENSE` file is currently included in this repository. Add a license of your choice before accepting external contributions or distributing publicly.
