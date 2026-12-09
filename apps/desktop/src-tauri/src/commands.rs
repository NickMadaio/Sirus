// The commands the web side may call (see apps/desktop/src/bridge/tauri.ts).
use std::time::Duration;

use tauri::{AppHandle, State, WebviewWindow};

use crate::core_sidecar::{CoreInfo, CoreState};
use crate::shortcut::ShortcutStore;
use crate::surface_claim::ClaimState;

/// The core's address and token. Waits for the server's ready line (up to 30 s).
#[tauri::command]
pub async fn core_info(state: State<'_, CoreState>) -> Result<CoreInfo, String> {
    state.wait(Duration::from_secs(30)).await
}

/// A message to show in home if the global shortcut could not be registered.
#[tauri::command]
pub fn shortcut_error(state: State<'_, ShortcutStore>) -> Option<String> {
    state.error()
}

/// The display name of the companion app that owns the chat bar right now, if one does.
#[tauri::command]
pub fn chatbar_claim(state: State<'_, ClaimState>) -> Option<String> {
    state.owner()
}

#[tauri::command]
pub fn toggle_chatbar(app: AppHandle) {
    crate::panels::toggle_chatbar(&app);
}

#[tauri::command]
pub fn open_home(app: AppHandle) {
    crate::home::show(&app);
    crate::panels::hide_chatbar(&app);
}

/// Hide the calling window: the chat bar as a panel, home with the Dock switch.
#[tauri::command]
pub fn hide_window(app: AppHandle, window: WebviewWindow) {
    match window.label() {
        "chatbar" => crate::panels::hide_chatbar(&app),
        "home" => crate::home::hide(&app),
        _ => {
            let _ = window.hide();
        }
    }
}

#[tauri::command]
pub fn set_chatbar_height(app: AppHandle, height: f64) {
    crate::panels::set_chatbar_height(&app, height);
}
