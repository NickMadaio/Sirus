// "Choose folder…": a native folder dialog for picking the brain.
//
// The page only gets back the path the user chose (or nothing if they cancelled). SIRUS still
// validates that path in the core before using it, so this command grants no file access.
use std::path::PathBuf;

use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

/// The dialog's answer as text: `None` for a cancel, an error for a path that is not a usable
/// absolute folder path.
pub fn folder_answer(picked: Option<PathBuf>) -> Result<Option<String>, String> {
    let Some(path) = picked else { return Ok(None) };
    if !path.is_absolute() {
        return Err("The chosen folder has no full path.".to_string());
    }
    path.into_os_string()
        .into_string()
        .map(Some)
        .map_err(|_| "The chosen folder's name could not be read.".to_string())
}

#[tauri::command]
pub async fn pick_folder(app: AppHandle) -> Result<Option<String>, String> {
    // The blocking dialog must not run on the async executor's thread.
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("Choose a folder for the brain")
            .blocking_pick_folder()
            .and_then(|path| path.into_path().ok())
    })
    .await
    .map_err(|e| e.to_string())?;
    folder_answer(picked)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cancel_is_none() {
        assert_eq!(folder_answer(None), Ok(None));
    }

    #[test]
    fn an_absolute_path_comes_back_as_text() {
        let path = std::env::temp_dir().join("Notes");
        let text = path.to_str().unwrap().to_string();
        assert_eq!(folder_answer(Some(path)), Ok(Some(text)));
    }

    #[test]
    fn a_relative_path_is_refused() {
        assert!(folder_answer(Some(PathBuf::from("Notes"))).is_err());
    }
}
