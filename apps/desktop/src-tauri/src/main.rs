// SIRUS desktop shell (M10): home window and chat bar around the web front end,
// the core server as a child process, a global shortcut, a tray icon.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod brain;
mod claim_parse;
mod capabilities;
mod chatbar_frame;
mod commands;
mod core_sidecar;
mod guard;
mod home;
mod notify;
mod panels;
mod picker;
mod quit;
mod reveal;
mod screen_settings;
mod shortcut;
mod surface_claim;
mod tray;

use tauri::{Manager, RunEvent};

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_nspanel::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(guard::plugin())
        .plugin(shortcut::plugin())
        .manage(core_sidecar::CoreState::new())
        .manage(quit::QuitState::default())
        .manage(shortcut::ShortcutStore::default())
        .manage(surface_claim::ClaimState::default())
        .invoke_handler(tauri::generate_handler![
            commands::core_info,
            commands::shortcut_error,
            commands::chatbar_claim,
            commands::toggle_chatbar,
            commands::open_home,
            commands::hide_window,
            commands::set_chatbar_height,
            brain::open_brain_folder,
            picker::pick_folder,
            reveal::reveal_folder,
            screen_settings::open_screen_settings,
            screen_settings::open_privacy_settings,
            notify::notify_permission,
            notify::notify_request_permission,
            notify::notify_show,
            notify::app_focused,
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            // A failed registration is recorded and shown in home, never swallowed.
            let _ = shortcut::apply(&handle, shortcut::DEFAULT_SHORTCUT);
            panels::create_panels(&handle)?;
            home::create(&handle)?;
            home::hide_on_close(&handle);
            tray::create(&handle)?;
            notify::on_click(&handle);
            core_sidecar::spawn(&handle);
            surface_claim::start(&handle);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building the SIRUS app");

    app.run(|handle, event| match event {
        // With every window hidden the app lives on in the tray: only an explicit quit exits.
        RunEvent::ExitRequested { api, code, .. } => {
            // An explicit quit first asks about any model SIRUS loaded; `begin` exits again itself.
            if code.is_none() || quit::begin(handle) {
                api.prevent_exit();
            }
        }
        RunEvent::Exit => handle.state::<core_sidecar::CoreState>().kill(),
        _ => {}
    });
}
