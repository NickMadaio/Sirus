// "Open Screen Recording settings": jump to the macOS pane where "SIRUS Helper" is turned on.
//
// The page names nothing: this opens one fixed system URL, so a compromised page cannot use the
// command to open anything else.
use tauri::AppHandle;
use tauri_plugin_shell::ShellExt;

/// The Screen & System Audio Recording pane of Privacy & Security.
pub const SCREEN_RECORDING_PANE: &str =
    "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture";

/// The panes the Permissions page may open, by the name it uses for each. Nothing else is opened.
pub fn privacy_pane_url(pane: &str) -> Option<&'static str> {
    match pane {
        "accessibility" => Some(
            "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
        ),
        "screenRecording" => Some(SCREEN_RECORDING_PANE),
        "automation" => {
            Some("x-apple.systempreferences:com.apple.preference.security?Privacy_Automation")
        }
        "notifications" => {
            Some("x-apple.systempreferences:com.apple.Notifications-Settings.extension")
        }
        _ => None,
    }
}

/// Opens one of the privacy panes in System Settings. An unknown name is refused, so the page
/// cannot use this to open an arbitrary URL.
#[tauri::command]
#[allow(deprecated)] // the shell plugin's `open` is what this app already ships
pub fn open_privacy_settings(app: AppHandle, pane: String) -> Result<(), String> {
    let url =
        privacy_pane_url(&pane).ok_or_else(|| "That settings pane is not known.".to_string())?;
    app.shell().open(url, None).map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(deprecated)] // the shell plugin's `open` is what this app already ships
pub fn open_screen_settings(app: AppHandle) -> Result<(), String> {
    app.shell().open(SCREEN_RECORDING_PANE, None).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_only_the_panes_it_names() {
        assert!(privacy_pane_url("accessibility").unwrap().ends_with("Privacy_Accessibility"));
        assert_eq!(privacy_pane_url("screenRecording"), Some(SCREEN_RECORDING_PANE));
        assert!(privacy_pane_url("automation").unwrap().ends_with("Privacy_Automation"));
        assert!(privacy_pane_url("notifications").unwrap().contains("Notifications"));
        assert_eq!(privacy_pane_url("https://example.com"), None);
        assert_eq!(privacy_pane_url(""), None);
    }

    #[test]
    fn opens_the_screen_recording_pane_and_nothing_else() {
        assert_eq!(
            SCREEN_RECORDING_PANE,
            "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"
        );
    }
}
