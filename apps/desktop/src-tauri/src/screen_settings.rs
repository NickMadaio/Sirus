// "Open Screen Recording settings": jump to the macOS pane where "SIRUS Helper" is turned on.
//
// The page names nothing: this opens one fixed system URL, so a compromised page cannot use the
// command to open anything else.
use tauri::AppHandle;
use tauri_plugin_shell::ShellExt;

/// The Screen & System Audio Recording pane of Privacy & Security.
pub const SCREEN_RECORDING_PANE: &str =
    "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture";

#[tauri::command]
#[allow(deprecated)] // the shell plugin's `open` is what this app already ships
pub fn open_screen_settings(app: AppHandle) -> Result<(), String> {
    app.shell().open(SCREEN_RECORDING_PANE, None).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_the_screen_recording_pane_and_nothing_else() {
        assert_eq!(
            SCREEN_RECORDING_PANE,
            "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"
        );
    }
}
