// Resizing the camera window by its edges. Windows does it, and asks the
// window about each new size before showing it (WM_SIZING). That is where the
// aspect ratio is kept: the page only hears of a size once it is on screen.
use std::sync::Mutex;
use tauri::WebviewWindow;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{
    MINMAXINFO, WMSZ_BOTTOM, WMSZ_BOTTOMLEFT, WMSZ_LEFT, WMSZ_RIGHT, WMSZ_TOP, WMSZ_TOPLEFT,
    WMSZ_TOPRIGHT, WM_GETMINMAXINFO, WM_SIZING,
};

type Size = (f64, f64); // width and height

// None while the window may be resized freely
static RATIO: Mutex<Option<Size>> = Mutex::new(None);
// The smallest and the largest size Windows allows
static LIMITS: Mutex<(Size, Size)> = Mutex::new(((0.0, 0.0), (f64::MAX, f64::MAX)));

// The aspect ratio picked in the settings (window.ts)
#[tauri::command]
pub fn keep_ratio(ratio: Option<Size>) {
    *RATIO.lock().unwrap() = ratio;
}

pub fn watch(window: &WebviewWindow) -> tauri::Result<()> {
    let _ = unsafe { SetWindowSubclass(window.hwnd()?, Some(on_message), 1, 0) };
    Ok(())
}

unsafe extern "system" fn on_message(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    match message {
        WM_GETMINMAXINFO => {
            let result = DefSubclassProc(window, message, wparam, lparam);
            let info = &*(lparam.0 as *const MINMAXINFO);
            let [min, max] =
                [info.ptMinTrackSize, info.ptMaxTrackSize].map(|p| (p.x.into(), p.y.into()));
            *LIMITS.lock().unwrap() = (min, max);
            return result;
        }
        WM_SIZING => {
            let ratio = *RATIO.lock().unwrap();
            if let Some(ratio) = ratio {
                fit(&mut *(lparam.0 as *mut RECT), wparam.0 as u32, ratio);
                return LRESULT(1);
            }
        }
        _ => {}
    }
    DefSubclassProc(window, message, wparam, lparam)
}

// Changes the size Windows proposes to the nearest one with the ratio. The
// side or corner across from the dragged one stays where it is. Dragging a
// side makes the window grow to the right or downwards as well.
fn fit(rect: &mut RECT, dragged: u32, (rw, rh): Size) {
    let width_for = |height: f64| height / rh * rw;
    let width = f64::from(rect.right - rect.left);
    let height = f64::from(rect.bottom - rect.top);
    let wanted = match dragged {
        WMSZ_LEFT | WMSZ_RIGHT => width,
        WMSZ_TOP | WMSZ_BOTTOM => width_for(height),
        // The point of the diagonal that is nearest to the mouse
        _ => (width * rw + height * rh) * rw / (rw * rw + rh * rh),
    };
    let (min, max) = *LIMITS.lock().unwrap();
    let smallest = min.0.max(width_for(min.1));
    let largest = max.0.min(width_for(max.1));
    // Rounded like heightForWidth() in window.ts
    let width = wanted.min(largest).max(smallest).round();
    let height = (width / rw * rh).round();

    if matches!(dragged, WMSZ_LEFT | WMSZ_TOPLEFT | WMSZ_BOTTOMLEFT) {
        rect.left = rect.right - width as i32;
    } else {
        rect.right = rect.left + width as i32;
    }
    if matches!(dragged, WMSZ_TOP | WMSZ_TOPLEFT | WMSZ_TOPRIGHT) {
        rect.top = rect.bottom - height as i32;
    } else {
        rect.bottom = rect.top + height as i32;
    }
}
