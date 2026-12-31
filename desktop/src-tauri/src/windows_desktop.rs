use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewWindow};

pub const DEFAULT_WIDTH: i32 = 360;
pub const DEFAULT_HEIGHT: i32 = 540;
pub const MIN_WIDTH: i32 = 290;
pub const MIN_HEIGHT: i32 = 360;
const EDGE_MARGIN: i32 = 24;
const MIN_VISIBLE_PX_X: i32 = 60;
const MIN_VISIBLE_PX_Y: i32 = 40;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DesktopMode {
    Desktop,
    Standard,
}

impl Default for DesktopMode {
    fn default() -> Self {
        Self::Desktop
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WindowState {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    #[serde(default)]
    pub mode: DesktopMode,
}

#[derive(Debug, Clone, Copy)]
pub struct MonitorWorkArea {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

pub struct DesktopRuntimeState {
    pub state_path: PathBuf,
    pub inner: Arc<Mutex<WindowState>>,
    save_generation: Arc<AtomicU64>,
}

impl DesktopRuntimeState {
    pub fn load(app: &AppHandle) -> Self {
        let dir = app
            .path()
            .app_data_dir()
            .unwrap_or_else(|_| std::env::temp_dir().join("x-tracker"));
        let _ = fs::create_dir_all(&dir);
        let state_path = dir.join("window_state.json");

        let default_state = default_window_state();
        let loaded = fs::read_to_string(&state_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<WindowState>(&raw).ok())
            .map(sanitize_window_state)
            .unwrap_or(default_state);

        Self {
            state_path,
            inner: Arc::new(Mutex::new(loaded)),
            save_generation: Arc::new(AtomicU64::new(0)),
        }
    }

    /// Writes the current state immediately to disk.
    pub fn flush_save(&self) {
        if let Ok(guard) = self.inner.lock() {
            write_state_file(&self.state_path, &guard);
        }
    }

    /// Debounces disk writes so dragging/resizing never thrashes the filesystem.
    pub fn schedule_save(&self) {
        let gen = self.save_generation.fetch_add(1, Ordering::SeqCst) + 1;
        let save_gen = Arc::clone(&self.save_generation);
        let inner = Arc::clone(&self.inner);
        let path = self.state_path.clone();

        std::thread::Builder::new()
            .name("xtracker-state-save".into())
            .spawn(move || {
                std::thread::sleep(Duration::from_millis(350));
                if save_gen.load(Ordering::SeqCst) == gen {
                    if let Ok(guard) = inner.lock() {
                        write_state_file(&path, &guard);
                    }
                }
            })
            .ok();
    }

    pub fn mode(&self) -> DesktopMode {
        self.inner.lock().map(|s| s.mode).unwrap_or_default()
    }

    pub fn set_mode(&self, mode: DesktopMode) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.mode = mode;
        }
        self.flush_save();
    }

    pub fn update_bounds_debounced(&self, x: i32, y: i32, width: i32, height: i32) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.x = x;
            guard.y = y;
            guard.width = width.max(MIN_WIDTH).min(1600);
            guard.height = height.max(MIN_HEIGHT).min(1400);
        }
        self.schedule_save();
    }

    /// Ensures the in-memory geometry is still visible on at least one connected monitor.
    /// Returns true if the coordinates had to be clamped back onto a visible display.
    pub fn ensure_on_screen(&self) -> bool {
        if let Ok(mut guard) = self.inner.lock() {
            let before = (guard.x, guard.y, guard.width, guard.height);
            ensure_visible_across_monitors(&mut guard);
            let after = (guard.x, guard.y, guard.width, guard.height);
            if before != after {
                drop(guard);
                self.flush_save();
                return true;
            }
        }
        false
    }

    pub fn snapshot(&self) -> WindowState {
        self.inner
            .lock()
            .map(|s| s.clone())
            .unwrap_or_else(|_| default_window_state())
    }
}

fn write_state_file(path: &PathBuf, state: &WindowState) {
    if let Ok(json) = serde_json::to_string_pretty(state) {
        let tmp = path.with_extension("json.tmp");
        if fs::write(&tmp, &json).is_ok() {
            let _ = fs::rename(&tmp, path).or_else(|_| fs::write(path, &json));
        } else {
            let _ = fs::write(path, &json);
        }
    }
}

fn sanitize_window_state(mut state: WindowState) -> WindowState {
    state.width = state.width.max(MIN_WIDTH).min(1600);
    state.height = state.height.max(MIN_HEIGHT).min(1400);
    ensure_visible_across_monitors(&mut state);
    state
}

fn default_window_state() -> WindowState {
    let area = get_primary_work_area();
    let width = DEFAULT_WIDTH.min((area.right - area.left).max(MIN_WIDTH));
    let height = DEFAULT_HEIGHT.min((area.bottom - area.top).max(MIN_HEIGHT));
    WindowState {
        x: area.right - width - EDGE_MARGIN,
        y: area.top + EDGE_MARGIN,
        width,
        height,
        mode: DesktopMode::Desktop,
    }
}

/// Multi-monitor-safe visibility check:
/// - Keeps the window untouched if it has sufficient visible overlap with ANY connected monitor.
/// - Only clamps back onto the primary monitor if all monitors that held it were disconnected.
fn ensure_visible_across_monitors(state: &mut WindowState) {
    let monitors = get_all_monitor_work_areas();
    if monitors.is_empty() {
        let primary = get_primary_work_area();
        clamp_state_to_area(state, primary);
        return;
    }

    let w_left = state.x;
    let w_top = state.y;
    let w_right = state.x + state.width;
    let w_bottom = state.y + state.height;

    let visible_on_any = monitors.iter().any(|m| {
        let overlap_x = (w_right.min(m.right) - w_left.max(m.left)).max(0);
        let overlap_y = (w_bottom.min(m.bottom) - w_top.max(m.top)).max(0);
        overlap_x >= MIN_VISIBLE_PX_X.min(state.width)
            && overlap_y >= MIN_VISIBLE_PX_Y.min(state.height)
    });

    if !visible_on_any {
        let primary = get_primary_work_area();
        clamp_state_to_area(state, primary);
    }
}

fn clamp_state_to_area(state: &mut WindowState, area: MonitorWorkArea) {
    let area_w = (area.right - area.left).max(MIN_WIDTH);
    let area_h = (area.bottom - area.top).max(MIN_HEIGHT);
    state.width = state.width.min(area_w).max(MIN_WIDTH);
    state.height = state.height.min(area_h).max(MIN_HEIGHT);
    let max_x = (area.right - state.width).max(area.left);
    let max_y = (area.bottom - state.height).max(area.top);
    state.x = state.x.clamp(area.left, max_x);
    state.y = state.y.clamp(area.top, max_y);
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::{null, null_mut};
    use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering};
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO,
    };
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallWindowProcW, CreateWindowExW, DefWindowProcW, DispatchMessageW, EnumWindows,
        FindWindowExW, FindWindowW, GetMessageW, GetWindowLongPtrW, GetWindowRect, IsWindow,
        RegisterClassW, RegisterWindowMessageW, SendMessageTimeoutW, SetWindowLongPtrW,
        SetWindowPos, SystemParametersInfoW, TranslateMessage, CW_USEDEFAULT, GWL_EXSTYLE,
        GWLP_HWNDPARENT, GWLP_WNDPROC, HWND_BOTTOM, HWND_TOP, MSG, SMTO_NORMAL,
        SPI_GETWORKAREA, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
        WINDOWPOS, WM_DISPLAYCHANGE, WM_DPICHANGED, WM_POWERBROADCAST, WM_WINDOWPOSCHANGING,
        WNDCLASSW, WNDPROC, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW, WS_POPUP,
    };

    const PBT_APMRESUMEAUTOMATIC: usize = 0x0012;
    const PBT_APMRESUMESUSPEND: usize = 0x0007;

    static WIDGET_HWND: AtomicIsize = AtomicIsize::new(0);
    static ORIGINAL_WNDPROC: AtomicIsize = AtomicIsize::new(0);
    static TASKBAR_CREATED_MSG: AtomicU32 = AtomicU32::new(0);
    static DESKTOP_MODE_ACTIVE: AtomicBool = AtomicBool::new(true);

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    pub fn primary_work_area() -> MonitorWorkArea {
        let mut rect = RECT {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1080,
        };
        unsafe {
            SystemParametersInfoW(SPI_GETWORKAREA, 0, &mut rect as *mut _ as *mut _, 0);
        }
        MonitorWorkArea {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
        }
    }

    pub fn all_monitor_work_areas() -> Vec<MonitorWorkArea> {
        unsafe extern "system" fn mon_enum_proc(
            hmonitor: HMONITOR,
            _hdc: HDC,
            _rect: *mut RECT,
            lparam: LPARAM,
        ) -> BOOL {
            let list = &mut *(lparam as *mut Vec<MonitorWorkArea>);
            let mut info = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                rcMonitor: RECT {
                    left: 0,
                    top: 0,
                    right: 0,
                    bottom: 0,
                },
                rcWork: RECT {
                    left: 0,
                    top: 0,
                    right: 0,
                    bottom: 0,
                },
                dwFlags: 0,
            };
            if GetMonitorInfoW(hmonitor, &mut info) != 0 {
                list.push(MonitorWorkArea {
                    left: info.rcWork.left,
                    top: info.rcWork.top,
                    right: info.rcWork.right,
                    bottom: info.rcWork.bottom,
                });
            }
            1
        }

        let mut list: Vec<MonitorWorkArea> = Vec::new();
        unsafe {
            EnumDisplayMonitors(
                null_mut(),
                null(),
                Some(mon_enum_proc),
                &mut list as *mut _ as LPARAM,
            );
        }
        list
    }

    /// Discovers the Windows desktop shell window hierarchy.
    ///
    /// Handles both:
    /// - Windows 10 / Windows 11 22H2–23H2: top-level host containing `SHELLDLL_DefView`
    ///   with a sibling `WorkerW` directly behind desktop icons.
    /// - Windows 11 24H2+: raised desktop where `SHELLDLL_DefView` and `WorkerW` are hosted
    ///   directly inside `Progman`.
    unsafe fn discover_desktop_host() -> HWND {
        let progman_class = to_wide("Progman");
        let progman = FindWindowW(progman_class.as_ptr(), null());
        if progman.is_null() {
            return null_mut();
        }

        // Request Explorer to initialize its desktop WorkerW layer (idempotent).
        let mut _result: usize = 0;
        let _ = SendMessageTimeoutW(
            progman,
            0x052C,
            0x000D,
            0x0001,
            SMTO_NORMAL,
            1000,
            &mut _result,
        );

        let defview_class = to_wide("SHELLDLL_DefView");
        // Windows 11 24H2+: SHELLDLL_DefView is directly under Progman.
        let defview_in_progman = FindWindowExW(progman, null_mut(), defview_class.as_ptr(), null());
        if !defview_in_progman.is_null() {
            return progman;
        }

        // Classic Windows 10 / 11 22H2–23H2: find the top-level window hosting SHELLDLL_DefView.
        struct SearchState {
            defview_class: Vec<u16>,
            defview_host: HWND,
        }

        unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let state = &mut *(lparam as *mut SearchState);
            let child = FindWindowExW(hwnd, null_mut(), state.defview_class.as_ptr(), null());
            if !child.is_null() {
                state.defview_host = hwnd;
                return 0;
            }
            1
        }

        let mut search = SearchState {
            defview_class,
            defview_host: null_mut(),
        };
        EnumWindows(Some(enum_proc), &mut search as *mut _ as LPARAM);

        if !search.defview_host.is_null() {
            search.defview_host
        } else {
            progman
        }
    }

    fn apply_layer(hwnd: HWND, mode: DesktopMode) {
        if hwnd.is_null() {
            return;
        }
        DESKTOP_MODE_ACTIVE.store(mode == DesktopMode::Desktop, Ordering::SeqCst);

        unsafe {
            if IsWindow(hwnd) == 0 {
                return;
            }

            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            match mode {
                DesktopMode::Desktop => {
                    // Hide from taskbar & Alt+Tab.
                    let desired =
                        (ex_style | (WS_EX_TOOLWINDOW as isize)) & !(WS_EX_APPWINDOW as isize);
                    if desired != ex_style {
                        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, desired);
                    }

                    // Design note for WebView2 interactivity:
                    // Parenting a Chromium/WebView2 HWND directly behind SHELLDLL_DefView via
                    // SetParent(hwnd, workerw) causes Windows' desktop icon layer to intercept
                    // all pointer clicks (breaking task checkboxes, drag handle, and menus).
                    // Instead, we assign the discovered desktop host (Progman or WorkerW host
                    // of SHELLDLL_DefView) as the owner via GWLP_HWNDPARENT AND enforce
                    // HWND_BOTTOM inside WM_WINDOWPOSCHANGING via our Win32 subclass:
                    //   - Normal apps (Chrome, VS Code, Explorer) always stay above the widget.
                    //   - Clicking checkboxes, drag handle, or typing never raises it over apps.
                    //   - Win+D / Show Desktop keeps it visible on the wallpaper.
                    let owner = discover_desktop_host();
                    if !owner.is_null() {
                        SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, owner as isize);
                    } else {
                        // Explorer / Progman may still be starting right after Windows sign-in.
                        reapply_after_shell_event(true);
                    }
                    SetWindowPos(
                        hwnd,
                        HWND_BOTTOM,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                    );
                }
                DesktopMode::Standard => {
                    // Properly restore normal top-level application window styles:
                    // clear WS_EX_TOOLWINDOW, detach desktop owner, stop pinning to HWND_BOTTOM.
                    let desired =
                        (ex_style & !(WS_EX_TOOLWINDOW as isize)) | (WS_EX_APPWINDOW as isize);
                    if desired != ex_style {
                        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, desired);
                    }
                    SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, 0);
                    SetWindowPos(
                        hwnd,
                        HWND_TOP,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                    );
                }
            }
        }
    }

    unsafe fn clamp_hwnd_to_connected_monitors(hwnd: HWND) {
        if hwnd.is_null() || IsWindow(hwnd) == 0 {
            return;
        }
        let mut rect = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        if GetWindowRect(hwnd, &mut rect) == 0 {
            return;
        }
        let mut temp = WindowState {
            x: rect.left,
            y: rect.top,
            width: (rect.right - rect.left).max(MIN_WIDTH),
            height: (rect.bottom - rect.top).max(MIN_HEIGHT),
            mode: if DESKTOP_MODE_ACTIVE.load(Ordering::SeqCst) {
                DesktopMode::Desktop
            } else {
                DesktopMode::Standard
            },
        };
        let before = (temp.x, temp.y, temp.width, temp.height);
        ensure_visible_across_monitors(&mut temp);
        if (temp.x, temp.y, temp.width, temp.height) != before {
            let z = if DESKTOP_MODE_ACTIVE.load(Ordering::SeqCst) {
                HWND_BOTTOM
            } else {
                HWND_TOP
            };
            SetWindowPos(
                hwnd,
                z,
                temp.x,
                temp.y,
                temp.width,
                temp.height,
                SWP_NOACTIVATE,
            );
        }
    }

    /// Re-attaches the widget to the desktop layer after `explorer.exe` restarts, display
    /// layout changes, or resume from sleep. Runs quick retries when Explorer is still booting.
    fn reapply_after_shell_event(with_retries: bool) {
        if !DESKTOP_MODE_ACTIVE.load(Ordering::SeqCst) {
            return;
        }
        let target_raw = WIDGET_HWND.load(Ordering::SeqCst);
        if target_raw == 0 {
            return;
        }
        std::thread::Builder::new()
            .name("xtracker-shell-recover".into())
            .spawn(move || {
                let delays: &[u64] = if with_retries {
                    &[250, 600, 1200, 2500, 4500]
                } else {
                    &[150]
                };
                for delay_ms in delays {
                    std::thread::sleep(Duration::from_millis(*delay_ms));
                    if !DESKTOP_MODE_ACTIVE.load(Ordering::SeqCst) {
                        return;
                    }
                    let hwnd = WIDGET_HWND.load(Ordering::SeqCst) as HWND;
                    if hwnd.is_null() {
                        return;
                    }
                    unsafe {
                        if IsWindow(hwnd) == 0 {
                            return;
                        }
                        let owner = discover_desktop_host();
                        if !owner.is_null() {
                            apply_layer(hwnd, DesktopMode::Desktop);
                            clamp_hwnd_to_connected_monitors(hwnd);
                            return;
                        }
                    }
                }
            })
            .ok();
    }

    /// Win32 subclass on the widget HWND that enforces `HWND_BOTTOM` in Desktop mode
    /// (preventing clicks or focus changes from ever raising it above Chrome/VS Code)
    /// and reacts to display, DPI, and sleep/wake events.
    unsafe extern "system" fn widget_subclass_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_WINDOWPOSCHANGING && DESKTOP_MODE_ACTIVE.load(Ordering::SeqCst) {
            let wp = lparam as *mut WINDOWPOS;
            if !wp.is_null() {
                (*wp).hwndInsertAfter = HWND_BOTTOM;
                (*wp).flags &= !SWP_NOZORDER;
            }
        } else if msg == WM_DISPLAYCHANGE || msg == WM_DPICHANGED {
            clamp_hwnd_to_connected_monitors(hwnd);
            if DESKTOP_MODE_ACTIVE.load(Ordering::SeqCst) {
                SetWindowPos(
                    hwnd,
                    HWND_BOTTOM,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                );
            }
        } else if msg == WM_POWERBROADCAST
            && (wparam == PBT_APMRESUMEAUTOMATIC || wparam == PBT_APMRESUMESUSPEND)
        {
            reapply_after_shell_event(true);
        }

        let prev_raw = ORIGINAL_WNDPROC.load(Ordering::SeqCst);
        if prev_raw != 0 {
            let prev: WNDPROC = std::mem::transmute::<isize, WNDPROC>(prev_raw);
            CallWindowProcW(prev, hwnd, msg, wparam, lparam)
        } else {
            DefWindowProcW(hwnd, msg, wparam, lparam)
        }
    }

    fn ensure_widget_subclass(hwnd: HWND) {
        if hwnd.is_null() {
            return;
        }
        unsafe {
            if ORIGINAL_WNDPROC.load(Ordering::SeqCst) == 0 {
                let prev = SetWindowLongPtrW(
                    hwnd,
                    GWLP_WNDPROC,
                    widget_subclass_proc as *const () as isize,
                );
                if prev != 0 {
                    ORIGINAL_WNDPROC.store(prev, Ordering::SeqCst);
                }
            }
        }
    }

    /// Top-level hidden listener window proc.
    /// NOTE: Unlike `HWND_MESSAGE` (which does NOT receive `HWND_BROADCAST` messages),
    /// a hidden top-level `WS_POPUP` window reliably receives `TaskbarCreated` when
    /// `explorer.exe` restarts, plus `WM_DISPLAYCHANGE` and `WM_POWERBROADCAST`.
    unsafe extern "system" fn watcher_wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        let taskbar_msg = TASKBAR_CREATED_MSG.load(Ordering::Relaxed);
        if taskbar_msg != 0 && msg == taskbar_msg {
            reapply_after_shell_event(true);
            return 0;
        }
        if msg == WM_DISPLAYCHANGE {
            reapply_after_shell_event(false);
            return 0;
        }
        if msg == WM_POWERBROADCAST
            && (wparam == PBT_APMRESUMEAUTOMATIC || wparam == PBT_APMRESUMESUSPEND)
        {
            reapply_after_shell_event(true);
            return 0;
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    /// Spawns a zero-polling, hidden top-level message listener for `TaskbarCreated`,
    /// display changes, and power resume events.
    pub fn ensure_shell_event_listener(widget_hwnd: HWND) {
        WIDGET_HWND.store(widget_hwnd as isize, Ordering::SeqCst);

        static STARTED: std::sync::Once = std::sync::Once::new();
        STARTED.call_once(|| {
            std::thread::Builder::new()
                .name("xtracker-shell-watcher".into())
                .spawn(|| unsafe {
                    let msg_name = to_wide("TaskbarCreated");
                    let registered = RegisterWindowMessageW(msg_name.as_ptr());
                    TASKBAR_CREATED_MSG.store(registered, Ordering::Relaxed);

                    let class_name = to_wide("XTrackerShellWatcher");
                    let hinstance = GetModuleHandleW(null());
                    let wc = WNDCLASSW {
                        style: 0,
                        lpfnWndProc: Some(watcher_wnd_proc),
                        cbClsExtra: 0,
                        cbWndExtra: 0,
                        hInstance: hinstance,
                        hIcon: null_mut(),
                        hCursor: null_mut(),
                        hbrBackground: null_mut(),
                        lpszMenuName: null(),
                        lpszClassName: class_name.as_ptr(),
                    };
                    let _ = RegisterClassW(&wc);

                    // CRITICAL: Parent MUST be null_mut() (top-level hidden WS_POPUP window),
                    // NOT HWND_MESSAGE, so Windows delivers HWND_BROADCAST messages like TaskbarCreated.
                    let hidden = CreateWindowExW(
                        WS_EX_TOOLWINDOW,
                        class_name.as_ptr(),
                        class_name.as_ptr(),
                        WS_POPUP,
                        CW_USEDEFAULT,
                        CW_USEDEFAULT,
                        0,
                        0,
                        null_mut(),
                        null_mut(),
                        hinstance,
                        null(),
                    );
                    if hidden.is_null() {
                        return;
                    }

                    let mut msg: MSG = std::mem::zeroed();
                    while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
                        TranslateMessage(&msg);
                        DispatchMessageW(&msg);
                    }
                })
                .ok();
        });
    }

    pub fn send_to_bottom(window: &WebviewWindow) {
        if !DESKTOP_MODE_ACTIVE.load(Ordering::SeqCst) {
            return;
        }
        if let Ok(raw) = window.hwnd() {
            let hwnd = raw.0 as HWND;
            if !hwnd.is_null() {
                unsafe {
                    if IsWindow(hwnd) != 0 {
                        SetWindowPos(
                            hwnd,
                            HWND_BOTTOM,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                        );
                    }
                }
            }
        }
    }

    pub fn position_window(hwnd: HWND, state: &WindowState) {
        if hwnd.is_null() {
            return;
        }
        let z = if state.mode == DesktopMode::Desktop {
            HWND_BOTTOM
        } else {
            HWND_TOP
        };
        unsafe {
            SetWindowPos(
                hwnd,
                z,
                state.x,
                state.y,
                state.width,
                state.height,
                SWP_NOACTIVATE,
            );
        }
    }

    pub fn apply_window_mode(window: &WebviewWindow, state: &WindowState) {
        if let Ok(raw) = window.hwnd() {
            let hwnd = raw.0 as HWND;
            WIDGET_HWND.store(hwnd as isize, Ordering::SeqCst);
            ensure_widget_subclass(hwnd);
            position_window(hwnd, state);
            apply_layer(hwnd, state.mode);
            ensure_shell_event_listener(hwnd);
        }
    }
}

#[cfg(windows)]
fn get_primary_work_area() -> MonitorWorkArea {
    win::primary_work_area()
}

#[cfg(not(windows))]
fn get_primary_work_area() -> MonitorWorkArea {
    MonitorWorkArea {
        left: 0,
        top: 0,
        right: 1920,
        bottom: 1080,
    }
}

#[cfg(windows)]
fn get_all_monitor_work_areas() -> Vec<MonitorWorkArea> {
    win::all_monitor_work_areas()
}

#[cfg(not(windows))]
fn get_all_monitor_work_areas() -> Vec<MonitorWorkArea> {
    vec![get_primary_work_area()]
}

pub fn apply_desktop_placement(window: &WebviewWindow, state: &DesktopRuntimeState) {
    state.ensure_on_screen();
    let snapshot = state.snapshot();
    let _ = window.set_skip_taskbar(snapshot.mode == DesktopMode::Desktop);

    #[cfg(windows)]
    win::apply_window_mode(window, &snapshot);

    #[cfg(not(windows))]
    {
        let _ = (window, snapshot);
    }
}

pub fn enforce_bottom_z_order(window: &WebviewWindow) {
    #[cfg(windows)]
    win::send_to_bottom(window);

    #[cfg(not(windows))]
    {
        let _ = window;
    }
}

pub fn set_mode_and_apply(app: &AppHandle, mode: DesktopMode) {
    let state = app.state::<DesktopRuntimeState>();
    state.set_mode(mode);
    if let Some(window) = app.get_webview_window("widget") {
        apply_desktop_placement(&window, &state);
    }
}
