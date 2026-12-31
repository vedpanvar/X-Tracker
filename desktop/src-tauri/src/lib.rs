mod oauth_loopback;
mod windows_desktop;

use oauth_loopback::DesktopOAuthResult;
use std::sync::Mutex;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow, WindowEvent, Wry};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use windows_desktop::{DesktopMode, DesktopRuntimeState};

const TRAY_ID: &str = "xtracker-tray";

struct TrayAutostartState(Mutex<Option<CheckMenuItem<Wry>>>);

fn sync_autostart_tray_item(app: &AppHandle, enabled: bool) {
    if let Some(state) = app.try_state::<TrayAutostartState>() {
        if let Ok(guard) = state.0.lock() {
            if let Some(item) = guard.as_ref() {
                let _ = item.set_checked(enabled);
            }
        }
    }
    let _ = app.emit("xtracker://autostart-changed", enabled);
}

fn show_widget(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("widget") {
        let _ = window.show();
        let state = app.state::<DesktopRuntimeState>();
        windows_desktop::apply_desktop_placement(&window, &state);
    }
}

fn hide_widget(app: &AppHandle) {
    let state = app.state::<DesktopRuntimeState>();
    state.flush_save();
    if let Some(window) = app.get_webview_window("widget") {
        let _ = window.hide();
    }
}

#[tauri::command]
fn get_desktop_mode(state: tauri::State<'_, DesktopRuntimeState>) -> DesktopMode {
    state.mode()
}

#[tauri::command]
fn set_desktop_mode(app: AppHandle, mode: DesktopMode) {
    windows_desktop::set_mode_and_apply(&app, mode);
}

#[tauri::command]
fn hide_widget_window(app: AppHandle) {
    hide_widget(&app);
}

#[tauri::command]
fn start_widget_drag(window: WebviewWindow) -> Result<(), String> {
    window.start_dragging().map_err(|e| e.to_string())
}

#[tauri::command]
fn get_autostart_enabled(app: AppHandle) -> Result<bool, String> {
    app.autolaunch()
        .is_enabled()
        .map_err(|e| format!("Could not read Windows startup status: {e}"))
}

#[tauri::command]
fn set_autostart_enabled(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let res = if enabled {
        app.autolaunch().enable()
    } else {
        app.autolaunch().disable()
    };
    if let Err(err) = res {
        let current = app.autolaunch().is_enabled().unwrap_or(!enabled);
        sync_autostart_tray_item(&app, current);
        return Err(format!(
            "Could not update Windows startup registration: {err}"
        ));
    }
    let actual = app.autolaunch().is_enabled().unwrap_or(enabled);
    sync_autostart_tray_item(&app, actual);
    Ok(actual)
}

#[tauri::command]
fn desktop_cancel_google_oauth() {
    oauth_loopback::cancel_active_oauth();
}

#[tauri::command]
async fn desktop_start_google_oauth(
    app: AppHandle,
    client_id: String,
) -> Result<DesktopOAuthResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        oauth_loopback::start_google_oauth_blocking(&app, &client_id)
    })
    .await
    .map_err(|_| "Sign-in background task failed.".to_string())?
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "show", "Show X Tracker", true, None::<&str>)?;
    let hide_item = MenuItem::with_id(app, "hide", "Hide X Tracker", true, None::<&str>)?;
    let add_task_item = MenuItem::with_id(app, "add_task", "Add task", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;

    let desktop_mode_enabled = app.state::<DesktopRuntimeState>().mode() == DesktopMode::Desktop;
    let desktop_layer_item = CheckMenuItem::with_id(
        app,
        "desktop_layer",
        "Desktop wallpaper layer",
        true,
        desktop_mode_enabled,
        None::<&str>,
    )?;

    let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart_item = CheckMenuItem::with_id(
        app,
        "autostart",
        "Launch at Windows startup",
        true,
        autostart_enabled,
        None::<&str>,
    )?;

    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit X Tracker", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &show_item,
            &hide_item,
            &add_task_item,
            &sep1,
            &desktop_layer_item,
            &autostart_item,
            &sep2,
            &quit_item,
        ],
    )?;

    if let Some(state) = app.try_state::<TrayAutostartState>() {
        if let Ok(mut guard) = state.0.lock() {
            *guard = Some(autostart_item.clone());
        }
    }

    let desktop_layer_handle = desktop_layer_item.clone();

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("X Tracker")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "show" => {
                show_widget(app);
            }
            "hide" => {
                hide_widget(app);
            }
            "add_task" => {
                show_widget(app);
                if let Some(window) = app.get_webview_window("widget") {
                    let _ = window.set_focus();
                }
                let _ = app.emit("xtracker://open-add-task", ());
            }
            "desktop_layer" => {
                let current = app.state::<DesktopRuntimeState>().mode();
                let next = if current == DesktopMode::Desktop {
                    DesktopMode::Standard
                } else {
                    DesktopMode::Desktop
                };
                windows_desktop::set_mode_and_apply(app, next);
                let _ = desktop_layer_handle.set_checked(next == DesktopMode::Desktop);
            }
            "autostart" => {
                let enabled = app.autolaunch().is_enabled().unwrap_or(false);
                let next = !enabled;
                let res = if next {
                    app.autolaunch().enable()
                } else {
                    app.autolaunch().disable()
                };
                if res.is_ok() {
                    let actual = app.autolaunch().is_enabled().unwrap_or(next);
                    sync_autostart_tray_item(app, actual);
                } else {
                    sync_autostart_tray_item(app, enabled);
                }
            }
            "quit" => {
                let state = app.state::<DesktopRuntimeState>();
                state.flush_save();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(window) = app.get_webview_window("widget") {
                    let visible = window.is_visible().unwrap_or(false);
                    if visible {
                        hide_widget(app);
                    } else {
                        show_widget(app);
                    }
                }
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

fn persist_window_geometry_debounced(window: &WebviewWindow) {
    let app = window.app_handle();
    let state = app.state::<DesktopRuntimeState>();
    let pos = window.outer_position();
    let size = window.outer_size();
    if let (Ok(p), Ok(s)) = (pos, size) {
        if p.x > -10000
            && p.y > -10000
            && s.width >= windows_desktop::MIN_WIDTH as u32
            && s.height >= windows_desktop::MIN_HEIGHT as u32
        {
            state.update_bounds_debounced(p.x, p.y, s.width as i32, s.height as i32);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // Re-opening X Tracker via desktop shortcut always reveals the widget.
            show_widget(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .manage(TrayAutostartState(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            get_desktop_mode,
            set_desktop_mode,
            hide_widget_window,
            start_widget_drag,
            get_autostart_enabled,
            set_autostart_enabled,
            desktop_start_google_oauth,
            desktop_cancel_google_oauth,
        ])
        .setup(|app| {
            let desktop_state = DesktopRuntimeState::load(app.handle());
            app.manage(desktop_state);

            if let Some(window) = app.get_webview_window("widget") {
                let state = app.state::<DesktopRuntimeState>();
                // Always attach at saved position/size without stealing focus (safe for --autostart too).
                windows_desktop::apply_desktop_placement(&window, &state);
            }

            build_tray(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                // Hide cleanly to the Windows system tray instead of exiting.
                api.prevent_close();
                hide_widget(window.app_handle());
            }
            WindowEvent::Focused(false) => {
                // Re-pin bottom z-order when losing focus in desktop mode & flush pending bounds.
                let state = window.app_handle().state::<DesktopRuntimeState>();
                state.flush_save();
                if let Some(wv) = window.app_handle().get_webview_window("widget") {
                    windows_desktop::enforce_bottom_z_order(&wv);
                }
            }
            WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                if let Some(wv) = window.app_handle().get_webview_window("widget") {
                    persist_window_geometry_debounced(&wv);
                }
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("error while running X Tracker");
}
