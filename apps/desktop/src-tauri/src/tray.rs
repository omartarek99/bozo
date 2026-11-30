//! System tray icon and menu.
//!
//! Menu actions are forwarded to the frontend as `bozo://menu` events rather
//! than acted on here, so there is one place that decides what "open the chat"
//! or "mute voice" means.

use tauri::menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::pet::PET_LABEL;

pub const MENU_EVENT: &str = "bozo://menu";

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let chat = MenuItem::with_id(app, "chat", "Chat with Bozo", true, Some("Ctrl+Shift+B"))?;
    let toggle = MenuItem::with_id(app, "toggle", "Hide Bozo", true, None::<&str>)?;
    let mute = CheckMenuItem::with_id(app, "mute", "Mute voice", true, true, None::<&str>)?;
    let music = CheckMenuItem::with_id(app, "music", "Music reactions", true, true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings\u{2026}", true, None::<&str>)?;
    let about = MenuItem::with_id(app, "about", "About Bozo", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &chat,
            &PredefinedMenuItem::separator(app)?,
            &toggle,
            &mute,
            &music,
            &PredefinedMenuItem::separator(app)?,
            &settings,
            &about,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;

    TrayIconBuilder::with_id("bozo-tray")
        .icon(app.default_window_icon().cloned().ok_or_else(|| {
            tauri::Error::AssetNotFound("no default window icon for the tray".into())
        })?)
        .tooltip("Bozo")
        .menu(&menu)
        // The menu is on right-click, so a left-click can do something useful.
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| on_menu(app, &event, &toggle))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(window) = app.get_webview_window(PET_LABEL) {
                    let _ = window.show();
                }
                let _ = app.emit(MENU_EVENT, "chat");
            }
        })
        .build(app)?;

    Ok(())
}

fn on_menu<R: Runtime>(app: &AppHandle<R>, event: &MenuEvent, toggle: &MenuItem<R>) {
    let id = event.id().as_ref();

    if id == "quit" {
        app.exit(0);
        return;
    }

    if id == "toggle" {
        let window = app.get_webview_window(PET_LABEL);
        let visible = window
            .as_ref()
            .and_then(|w| w.is_visible().ok())
            .unwrap_or(true);
        if let Some(window) = window {
            let _ = if visible {
                window.hide()
            } else {
                window.show()
            };
        }
        if let Some(state) = app.try_state::<crate::pet::PetState>() {
            state
                .hidden
                .store(visible, std::sync::atomic::Ordering::Relaxed);
        }
        let _ = toggle.set_text(if visible { "Show Bozo" } else { "Hide Bozo" });
        let _ = app.emit("bozo://visibility", !visible);
        return;
    }

    let _ = app.emit(MENU_EVENT, id);
}
