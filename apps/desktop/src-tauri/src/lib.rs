//! Bozo — a tiny pixel-art robot that lives on your desktop.
//!
//! The Rust side owns everything the webview must never touch: OS window
//! geometry, the cursor watch that drives click-through, the tray, the
//! Anthropic API key, and every call that uses it.

mod audio;
mod beat;
mod chat_window;
mod claude;
mod local_chat;
mod media;
mod openai;
mod pet;
mod search;
mod secrets;
mod sys;
mod tray;
mod updater;

use std::sync::atomic::Ordering;

use tauri::{Emitter, Manager};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_sql::{Migration, MigrationKind};

pub use claude::ChatState;
pub use pet::PetState;

/// Chat history lives in SQLite (§2). One table, newest-last.
fn migrations() -> Vec<Migration> {
    vec![Migration {
        version: 1,
        description: "chat history",
        sql: "CREATE TABLE IF NOT EXISTS messages (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                role       TEXT    NOT NULL,
                text       TEXT    NOT NULL DEFAULT '',
                blocks     TEXT,
                sources    TEXT,
                emotion    TEXT,
                action     TEXT,
                tool_use_id TEXT,
                created_at INTEGER NOT NULL
              );
              CREATE INDEX IF NOT EXISTS messages_created_at ON messages (created_at);",
        kind: MigrationKind::Up,
    }]
}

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
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:bozo.db", migrations())
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .manage(PetState::default())
        .manage(ChatState::default())
        .manage(local_chat::LocalChat::default())
        .manage(audio::MusicState::default())
        .manage(chat_window::PendingAsk::default())
        .invoke_handler(tauri::generate_handler![
            pet::set_pet_bounds,
            pet::set_drag_lock,
            pet::move_pet_by,
            pet::pet_position,
            pet::place_on_taskbar,
            pet::restore_position,
            pet::work_area,
            pet::idle_millis,
            pet::drop_pet,
            pet::set_pet_visible,
            chat_window::open_chat,
            chat_window::close_chat,
            chat_window::is_chat_open,
            chat_window::set_pending_ask,
            chat_window::take_pending_ask,
            chat_window::open_menu,
            chat_window::close_menu,
            chat_window::open_settings,
            chat_window::close_settings,
            claude::send_message,
            claude::cancel_message,
            claude::has_api_key,
            claude::api_key_hint,
            claude::save_api_key,
            claude::clear_api_key,
            claude::test_api_key,
            claude::available_models,
            claude::list_endpoint_models,
            claude::install_local_model,
            claude::warm_local_model,
            audio::start_music,
            audio::stop_music,
            audio::music_running,
            audio::audio_output_name,
            media::current_track,
        ])
        .setup(|app| {
            let handle = app.handle().clone();

            tray::build(&handle)?;
            pet::spawn_cursor_watch(handle.clone());
            pet::spawn_fullscreen_watch(handle.clone());

            // Built now, hidden, so a click on Bozo only has to show it.
            let _ = chat_window::prepare_menu(&handle);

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
        .build(tauri::generate_context!())
        .expect("error while building Bozo")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                app.state::<local_chat::LocalChat>().stop();
            }
        });
}
