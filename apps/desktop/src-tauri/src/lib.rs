//! Bozo — a tiny pixel-art robot that lives on your desktop.
//!
//! The Rust side owns everything the webview must never touch: OS window
//! geometry, the cursor watch that drives click-through, the tray, and (from
//! M3) the Anthropic API key and every call that uses it.

mod pet;
mod sys;
mod tray;

use std::sync::atomic::Ordering;

use tauri::{Emitter, Manager};
use tauri_plugin_autostart::MacosLauncher;

pub use pet::PetState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    // Single instance must be registered before anything else so a second
    // launch hands off to the running copy instead of racing it.
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window(pet::PET_LABEL) {
                let _ = window.show();
            }
            // A second launch is the user asking for Bozo's attention.
            let _ = app.emit(tray::MENU_EVENT, "chat");
        }));
    }

    builder
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .manage(PetState::default())
        .invoke_handler(tauri::generate_handler![
            pet::set_hit_mask,
            pet::set_drag_lock,
            pet::move_pet_by,
            pet::pet_position,
            pet::place_on_taskbar,
            pet::restore_position,
            pet::work_area,
            pet::idle_millis,
            pet::drop_pet,
            pet::set_pet_visible,
        ])
        .setup(|app| {
            let handle = app.handle().clone();

            tray::build(&handle)?;
            pet::spawn_cursor_watch(handle.clone());

            if let Some(window) = app.get_webview_window(pet::PET_LABEL) {
                // Start fully click-through. The frontend uploads a silhouette
                // as soon as it has drawn a frame, and the cursor watch takes
                // over from there; without this, the transparent window would
                // swallow clicks for the first few frames.
                let _ = window.set_ignore_cursor_events(true);
                if let Some(state) = app.try_state::<PetState>() {
                    state.ignoring.store(true, Ordering::Relaxed);
                }
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Bozo");
}
