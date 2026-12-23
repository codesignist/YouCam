// Keep a console window from opening next to the app in release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::ffi::c_void;
use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{Emitter, Manager};

// Moves the window along with the mouse until the button is let go. If that is
// before the move has begun, as in a click, tao 0.38 goes on waiting for its
// end and ignores every later one (tauri-apps/tao#1470). So it is first told
// that the last move has ended.
#[tauri::command]
fn drag(window: tauri::Window) -> tauri::Result<()> {
    const WM_EXITSIZEMOVE: u32 = 0x0232;
    #[link(name = "user32")]
    extern "system" {
        fn SendMessageW(hwnd: *mut c_void, msg: u32, wparam: usize, lparam: isize) -> isize;
    }
    unsafe { SendMessageW(window.hwnd()?.0, WM_EXITSIZEMOVE, 0, 0) };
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
        .invoke_handler(tauri::generate_handler![drag])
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
