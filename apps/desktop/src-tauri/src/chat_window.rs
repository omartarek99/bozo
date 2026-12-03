//! The chat panel window.
//!
//! A second window rather than a panel inside the pet window, for two reasons:
//! the pet window is click-through on transparent pixels and the chat must not
//! be, and the chat is the one part of Bozo allowed to take focus (§5.1).
//!
//! It is positioned beside Bozo and flips to his other side near a screen edge
//! (§5.3).

use tauri::{AppHandle, Manager, PhysicalPosition, Runtime, WebviewUrl, WebviewWindowBuilder};

use crate::pet::PET_LABEL;
use crate::sys;

pub const CHAT_LABEL: &str = "chat";

/// §5.3: "about 340x420".
const CHAT_W: f64 = 340.0;
const CHAT_H: f64 = 420.0;
/// Gap between Bozo and the panel.
const GAP: i32 = 12;

/// Place the panel beside Bozo, flipping sides and clamping near screen edges.
fn position_beside_pet<R: Runtime>(
    app: &AppHandle<R>,
    label: &str,
) -> Option<PhysicalPosition<i32>> {
    let pet = app.get_webview_window(PET_LABEL)?;
    let chat = app.get_webview_window(label)?;

    let pet_pos = pet.outer_position().ok()?;
    let pet_size = pet.outer_size().ok()?;
    let chat_size = chat.outer_size().ok()?;

    let area = sys::work_area_at(
        pet_pos.x + pet_size.width as i32 / 2,
        pet_pos.y + pet_size.height as i32 / 2,
    )?;

    let chat_w = chat_size.width as i32;
    let chat_h = chat_size.height as i32;

    // Prefer Bozo's left (he usually lives bottom-right); flip if there is no
    // room there but there is on the right.
    let left_x = pet_pos.x - chat_w - GAP;
    let right_x = pet_pos.x + pet_size.width as i32 + GAP;
    let x = if left_x >= area.x {
        left_x
    } else if right_x + chat_w <= area.right() {
        right_x
    } else {
        // Neither side fits: clamp inside the work area.
        left_x.max(area.x).min((area.right() - chat_w).max(area.x))
    };

    // Bottom-aligned with Bozo, then pushed up if it would leave the screen.
    let bottom = pet_pos.y + pet_size.height as i32;
    let y = (bottom - chat_h)
        .max(area.y)
        .min((area.bottom() - chat_h).max(area.y));

    Some(PhysicalPosition::new(x, y))
}

#[tauri::command]
pub async fn open_chat<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window(CHAT_LABEL) {
        if let Some(position) = position_beside_pet(&app, CHAT_LABEL) {
            let _ = existing.set_position(position);
        }
        existing.show().map_err(|e| e.to_string())?;
        // The chat is the one window allowed to steal focus, so the user can
        // start typing straight away.
        let _ = existing.set_focus();
        return Ok(());
    }

    let window = WebviewWindowBuilder::new(&app, CHAT_LABEL, WebviewUrl::default())
        .title("Bozo")
        .inner_size(CHAT_W, CHAT_H)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;

    if let Some(position) = position_beside_pet(&app, CHAT_LABEL) {
        let _ = window.set_position(position);
    }
    window.show().map_err(|e| e.to_string())?;
    let _ = window.set_focus();
    Ok(())
}

#[tauri::command]
pub fn close_chat<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(CHAT_LABEL) {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn is_chat_open<R: Runtime>(app: AppHandle<R>) -> bool {
    app.get_webview_window(CHAT_LABEL)
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false)
}

/* ------------------------------------------------------------- settings */

pub const SETTINGS_LABEL: &str = "settings";

/// Settings is an ordinary window: resizable, decorated, centred. It is read
/// and typed into at length, unlike the pet and the panel.
#[tauri::command]
pub async fn open_settings<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window(SETTINGS_LABEL) {
        existing.show().map_err(|e| e.to_string())?;
        let _ = existing.unminimize();
        let _ = existing.set_focus();
        return Ok(());
    }

    let window = WebviewWindowBuilder::new(&app, SETTINGS_LABEL, WebviewUrl::default())
        .title("Bozo — Settings")
        .inner_size(460.0, 600.0)
        .min_inner_size(380.0, 420.0)
        .resizable(true)
        .center()
        .build()
        .map_err(|e| e.to_string())?;

    let _ = window.set_focus();
    Ok(())
}

#[tauri::command]
pub fn close_settings<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(SETTINGS_LABEL) {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/* ----------------------------------------------------------- quick menu */

pub const MENU_LABEL: &str = "menu";

/// Small enough to feel like part of Bozo rather than another window.
const MENU_W: f64 = 260.0;
const MENU_H: f64 = 286.0;

/// Build the quick-menu window up front, hidden.
///
/// Creating it on demand raced: `open_menu` is async, and the two `click`
/// events a double-click produces both saw "no window yet" before either had
/// finished building one, so two menus appeared. Creating it once at startup
/// removes the race entirely, and makes the click feel instant rather than
/// spawning a webview while the user waits.
pub fn prepare_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    if app.get_webview_window(MENU_LABEL).is_some() {
        return Ok(());
    }
    WebviewWindowBuilder::new(app, MENU_LABEL, WebviewUrl::default())
        .title("Bozo")
        .inner_size(MENU_W, MENU_H)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .build()?;
    Ok(())
}

/// The panel that opens when Bozo is clicked: a few things to do with him,
/// and a box to ask him something without opening the whole chat.
///
/// Clicking him again dismisses it, so the click is a toggle rather than a
/// way to accumulate menus.
#[tauri::command]
pub fn open_menu<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    // Not async, and it never builds: the window already exists, so two
    // clicks in quick succession cannot interleave into two menus.
    prepare_menu(&app).map_err(|e| e.to_string())?;
    let Some(window) = app.get_webview_window(MENU_LABEL) else {
        return Ok(());
    };

    if window.is_visible().unwrap_or(false) {
        window.hide().map_err(|e| e.to_string())?;
        return Ok(());
    }

    if let Some(position) = position_beside_pet(&app, MENU_LABEL) {
        let _ = window.set_position(position);
    }
    window.show().map_err(|e| e.to_string())?;
    let _ = window.set_focus();
    Ok(())
}

#[tauri::command]
pub fn close_menu<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(MENU_LABEL) {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/* --------------------------------------------------- the parked question */

/// A question typed into the quick menu, waiting for the chat panel.
///
/// Parked here rather than broadcast: on the first open the panel is still
/// mounting and would miss an event, and losing the thing the user just typed
/// is the worst possible outcome for a one-line feature.
#[derive(Default)]
pub struct PendingAsk(pub std::sync::Mutex<Option<String>>);

#[tauri::command]
pub fn set_pending_ask<R: Runtime>(app: AppHandle<R>, text: String) -> Result<(), String> {
    let state = app.state::<PendingAsk>();
    *state.0.lock().map_err(|e| e.to_string())? = Some(text);
    Ok(())
}

#[tauri::command]
pub fn take_pending_ask<R: Runtime>(app: AppHandle<R>) -> Result<Option<String>, String> {
    let state = app.state::<PendingAsk>();
    let taken = state.0.lock().map_err(|e| e.to_string())?.take();
    Ok(taken)
}
