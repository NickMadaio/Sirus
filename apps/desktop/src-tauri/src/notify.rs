// Native notifications for chats that need the user or have ended. The web side decides
// WHAT to notify (apps/desktop/src/notify); this only shows it, and reports a click.
//
// The system's permission is asked only when the web side asks for it: when the first
// notification is about to be shown, or when the user turns notifications on in Settings.
// Nothing here runs at startup except registering the click handler.
use tauri::plugin::PermissionState;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

/// Sent to the home window with the chat's id when the user clicks a notification.
pub const OPEN_SESSION_EVENT: &str = "sirus://open-session";
const SESSION_KEY: &str = "sessionId";
const MAX_TITLE: usize = 80;
const MAX_BODY: usize = 240;

/// The words the web side expects for a permission state.
pub fn permission_label(state: PermissionState) -> &'static str {
    match state {
        PermissionState::Granted => "granted",
        PermissionState::Denied => "denied",
        _ => "prompt",
    }
}

/// At most `max` characters, never splitting one. A chat title can be anything.
pub fn clamp(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

/// The user is already looking at SIRUS: home has focus, or the chat bar is up.
pub fn is_attended(home_focused: bool, chatbar_visible: bool) -> bool {
    home_focused || chatbar_visible
}

#[tauri::command]
pub fn notify_permission(app: AppHandle) -> Result<String, String> {
    let state = app.notification().permission_state().map_err(|e| e.to_string())?;
    Ok(permission_label(state).to_string())
}

#[tauri::command]
pub fn notify_request_permission(app: AppHandle) -> Result<String, String> {
    let state = app.notification().request_permission().map_err(|e| e.to_string())?;
    Ok(permission_label(state).to_string())
}

#[tauri::command]
pub fn notify_show(
    app: AppHandle,
    title: String,
    body: String,
    session_id: String,
) -> Result<(), String> {
    app.notification()
        .builder()
        .title(clamp(&title, MAX_TITLE))
        .body(clamp(&body, MAX_BODY))
        .extra(SESSION_KEY, session_id)
        .show()
        .map_err(|e| e.to_string())
}

/// True when a notification would be redundant. Sync, so it runs on the main thread (the
/// chat bar is a panel and is read there).
#[tauri::command]
pub fn app_focused(app: AppHandle) -> bool {
    let home = app
        .get_webview_window("home")
        .map(|w| w.is_focused().unwrap_or(false) && w.is_visible().unwrap_or(false))
        .unwrap_or(false);
    is_attended(home, crate::panels::chatbar_visible(&app))
}

/// A click on a notification brings home forward on that chat. The chat id is kept as it
/// arrived: the web side checks it before opening anything.
pub fn on_click(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.notification().on_action(move |performed| {
        if performed.action_id() != "tap" {
            return;
        }
        let Some(id) = performed
            .notification()
            .and_then(|n| n.extra().get(SESSION_KEY))
            .and_then(|v| v.as_str())
            .map(str::to_owned)
        else {
            return;
        };
        crate::home::show(&handle);
        let _ = handle.emit_to("home", OPEN_SESSION_EVENT, id);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_for_each_permission_state() {
        assert_eq!(permission_label(PermissionState::Granted), "granted");
        assert_eq!(permission_label(PermissionState::Denied), "denied");
        assert_eq!(permission_label(PermissionState::Prompt), "prompt");
        assert_eq!(permission_label(PermissionState::PromptWithRationale), "prompt");
    }

    #[test]
    fn clamps_by_characters_not_bytes() {
        assert_eq!(clamp("hello", 10), "hello");
        assert_eq!(clamp("héllo wörld", 5), "héllo");
        assert_eq!(clamp("日本語のチャット", 3), "日本語");
        assert_eq!(clamp("", 3), "");
    }

    #[test]
    fn attended_when_home_is_focused_or_the_chat_bar_is_up() {
        assert!(is_attended(true, false));
        assert!(is_attended(false, true));
        assert!(!is_attended(false, false));
    }
}
