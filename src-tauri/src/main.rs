// Keep a console window from opening next to the app in release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod resize;

use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{Emitter, Manager};
use windows::Win32::UI::WindowsAndMessaging::{SendMessageW, WM_EXITSIZEMOVE};

// Moves the window along with the mouse until the button is let go. If that is
// before the move has begun, as in a click, tao 0.38 goes on waiting for its
// end and ignores every later one (tauri-apps/tao#1470). So it is first told
// that the last move has ended.
#[tauri::command]
fn drag(window: tauri::Window) -> tauri::Result<()> {
    unsafe { SendMessageW(window.hwnd()?, WM_EXITSIZEMOVE, None, None) };
    window.start_dragging()
}

fn main() {
    tauri::Builder::default()
        // Starting YouCam again only tells the running one, which shows its
        // camera window (main.ts). This plugin has to be the first one.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = app.emit("youcam:second-instance", ());
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        // WebView2 would ask whether "tauri.localhost" may use the camera, and
        // keep a "Block" for good. Windows' own camera setting still applies.
        .on_permission_request(|_webview, kind| match kind {
            PermissionKind::Camera => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .invoke_handler(tauri::generate_handler![drag, resize::keep_ratio])
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                resize::watch(&window)?;
            }
            Ok(())
        })
        // Closing the camera window quits the app, screen light included
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::Destroyed = event {
                    window.app_handle().exit(0);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running YouCam");
}
