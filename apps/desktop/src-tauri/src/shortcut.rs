// The global shortcut that toggles the chat bar. Default Control+Option+Space
// (Option+Space clashes with ChatGPT); the user can change it in settings.
// A failed registration is never silent: it is kept and shown in the home window.
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::core_sidecar::CoreInfo;

pub const DEFAULT_SHORTCUT: &str = "Control+Option+Space";
pub const ERROR_EVENT: &str = "sirus://shortcut-error";

/// The shortcut in force and the last registration error, if any.
#[derive(Default)]
pub struct ShortcutStore {
    active: Mutex<Option<Shortcut>>,
    error: Mutex<Option<String>>,
    /// The accelerator last asked for, so it can come back after a companion releases the bar.
    wanted: Mutex<Option<String>>,
    /// True while a companion owns the chat bar: nothing is registered.
    suspended: Mutex<bool>,
}

impl ShortcutStore {
    pub fn error(&self) -> Option<String> {
        self.error.lock().ok().and_then(|e| e.clone())
    }
}

/// The plugin, with the toggle handler. Every shortcut we register toggles the chat bar.
pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                crate::panels::toggle_chatbar(app);
            }
        })
        .build()
}

/// Register `accelerator`, replacing the previous one. Records and announces a failure.
pub fn apply(app: &AppHandle, accelerator: &str) -> Result<(), String> {
    let state = app.state::<ShortcutStore>();
    if let Ok(mut wanted) = state.wanted.lock() {
        *wanted = Some(accelerator.to_owned());
    }
    if state.suspended.lock().map(|s| *s).unwrap_or(false) {
        return Ok(());
    }
    let result = register(app, &state, accelerator);
    let message = result.as_ref().err().map(|e| {
        format!("The shortcut {accelerator} could not be registered ({e}). Another app may be using it; pick another in Settings.")
    });
    if let Ok(mut slot) = state.error.lock() {
        slot.clone_from(&message);
    }
    if let Some(text) = &message {
        eprintln!("[sirus] {text}");
        let _ = app.emit_to("home", ERROR_EVENT, text.clone());
    }
    result
}

fn register(app: &AppHandle, state: &ShortcutStore, accelerator: &str) -> Result<(), String> {
    let next: Shortcut = accelerator.parse().map_err(|e| format!("{e}"))?;
    let mut active = state.active.lock().map_err(|e| e.to_string())?;
    if *active == Some(next) {
        return Ok(());
    }
    let keys = app.global_shortcut();
    keys.register(next).map_err(|e| e.to_string())?;
    if let Some(previous) = active.replace(next) {
        let _ = keys.unregister(previous);
    }
    Ok(())
}

/// A companion took the chat bar: free the global shortcut until it lets go.
pub fn suspend(app: &AppHandle) {
    let state = app.state::<ShortcutStore>();
    if let Ok(mut suspended) = state.suspended.lock() {
        *suspended = true;
    }
    if let Some(previous) = state.active.lock().ok().and_then(|mut a| a.take()) {
        let _ = app.global_shortcut().unregister(previous);
    }
    if let Ok(mut slot) = state.error.lock() {
        *slot = None;
    };
}

/// The companion let go: register the shortcut again (the last one asked for, else the default).
pub fn resume(app: &AppHandle) {
    let state = app.state::<ShortcutStore>();
    if let Ok(mut suspended) = state.suspended.lock() {
        *suspended = false;
    }
    let wanted = state.wanted.lock().ok().and_then(|w| w.clone());
    let _ = apply(app, wanted.as_deref().unwrap_or(DEFAULT_SHORTCUT));
}

/// Once the core is up, use its `shortcut` setting if it differs from the default.
pub fn sync_from_settings(app: &AppHandle, info: CoreInfo) {
    let app = app.clone();
    std::thread::spawn(move || {
        let Some(wanted) = fetch_shortcut(&info) else { return };
        if wanted != DEFAULT_SHORTCUT {
            let _ = apply(&app, &wanted);
        }
    });
}

fn fetch_shortcut(info: &CoreInfo) -> Option<String> {
    let body = ureq::get(&format!("{}/api/settings", info.core_url))
        .set("Authorization", &format!("Bearer {}", info.token))
        .timeout(std::time::Duration::from_secs(5))
        .call()
        .ok()?
        .into_string()
        .ok()?;
    let json: serde_json::Value = serde_json::from_str(&body).ok()?;
    json.get("shortcut")?.as_str().map(str::to_owned).filter(|s| !s.is_empty())
}
