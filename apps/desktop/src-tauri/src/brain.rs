// "Open brain folder": show the brain's folder in Finder or Explorer.
//
// The page does not say which folder to open. This asks the core where the brain is
// (GET /api/brain) and opens only that folder, and only if it is a real directory, so a
// compromised page cannot use the command to open arbitrary files or programs.
use std::path::Path;
use std::time::Duration;

use serde_json::Value;
use tauri::{AppHandle, State};
use tauri_plugin_shell::ShellExt;

use crate::core_sidecar::{CoreInfo, CoreState};

/// The brain's path from the body of `GET /api/brain`, when a brain is available.
pub fn parse_brain_path(body: &str) -> Option<String> {
    let json: Value = serde_json::from_str(body).ok()?;
    if json.get("available")?.as_bool()? {
        json.get("path")?.as_str().map(str::to_owned).filter(|p| !p.is_empty())
    } else {
        None
    }
}

fn fetch_brain_path(info: &CoreInfo) -> Result<String, String> {
    let body = ureq::get(&format!("{}/api/brain", info.core_url))
        .set("Authorization", &format!("Bearer {}", info.token))
        .timeout(Duration::from_secs(5))
        .call()
        .map_err(|e| format!("could not ask the core for the brain: {e}"))?
        .into_string()
        .map_err(|e| e.to_string())?;
    parse_brain_path(&body).ok_or_else(|| "No brain is set up yet.".to_string())
}

/// The folder to open, or why not.
pub fn checked_folder(path: &str) -> Result<&Path, String> {
    let folder = Path::new(path);
    if folder.is_dir() {
        Ok(folder)
    } else {
        Err(format!("The brain folder {path} is not available (is the drive connected?)."))
    }
}

#[tauri::command]
#[allow(deprecated)] // the shell plugin's `open` is what this app already ships
pub async fn open_brain_folder(app: AppHandle, state: State<'_, CoreState>) -> Result<(), String> {
    let info = state.wait(Duration::from_secs(5)).await?;
    let path = tauri::async_runtime::spawn_blocking(move || fetch_brain_path(&info))
        .await
        .map_err(|e| e.to_string())??;
    checked_folder(&path)?;
    app.shell().open(path, None).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_path_of_an_available_brain() {
        let body = r#"{"available":true,"path":"/Users/x/Brain","noteCount":3,"readOnly":false}"#;
        assert_eq!(parse_brain_path(body).as_deref(), Some("/Users/x/Brain"));
    }

    #[test]
    fn no_path_when_the_brain_is_unavailable_or_the_reply_is_odd() {
        assert_eq!(parse_brain_path(r#"{"available":false,"path":"/gone","reason":"x"}"#), None);
        assert_eq!(parse_brain_path(r#"{"available":true,"path":""}"#), None);
        assert_eq!(parse_brain_path("not json"), None);
        assert_eq!(parse_brain_path("{}"), None);
    }

    #[test]
    fn only_a_real_directory_may_be_opened() {
        let here = std::env::temp_dir();
        assert!(checked_folder(here.to_str().unwrap()).is_ok());
        assert!(checked_folder("/definitely/not/here").is_err());
        let file = here.join("sirus-brain-test-file");
        std::fs::write(&file, "x").unwrap();
        assert!(checked_folder(file.to_str().unwrap()).is_err());
        let _ = std::fs::remove_file(file);
    }
}
