// The home window and the Dock presence that goes with it. While home is open SIRUS is a
// normal app; closing home hides it and drops to Accessory (no Dock icon, no Cmd+Tab).
use tauri::{ActivationPolicy, AppHandle, Manager, WebviewWindowBuilder, WindowEvent};

/// Home is declared in tauri.conf.json with `create: false` and built here, so it can refuse new
/// windows like the panels do (a config window has no such hook).
pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let Some(config) = app.config().app.windows.iter().find(|w| w.label == "home").cloned() else {
        return Ok(());
    };
    WebviewWindowBuilder::from_config(app, &config)?
        .on_new_window(crate::guard::deny_new_window(app.clone()))
        .build()?;
    Ok(())
}

pub fn show(app: &AppHandle) {
    let _ = app.set_activation_policy(ActivationPolicy::Regular);
    if let Some(home) = app.get_webview_window("home") {
        let _ = home.unminimize();
        let _ = home.show();
        let _ = home.set_focus();
    }
}

pub fn hide(app: &AppHandle) {
    if let Some(home) = app.get_webview_window("home") {
        let _ = home.hide();
    }
    let _ = app.set_activation_policy(ActivationPolicy::Accessory);
}

/// Closing home hides it instead; the tray and the shortcut stay as ways back.
pub fn hide_on_close(app: &AppHandle) {
    let Some(home) = app.get_webview_window("home") else { return };
    let handle = app.clone();
    home.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            hide(&handle);
        }
    });
}
