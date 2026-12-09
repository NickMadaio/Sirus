// "Show in Finder" for a project's folder.
//
// The page names a folder, but this opens it only if the core lists it as a project's folder
// (GET /api/projects) and it is a real directory, so a compromised page cannot use the command
// to open arbitrary files or programs.
use std::path::Path;
use std::time::Duration;

use serde_json::Value;
use tauri::{AppHandle, State};
use tauri_plugin_shell::ShellExt;

use crate::core_sidecar::{CoreInfo, CoreState};

/// Every project folder in the body of `GET /api/projects`.
pub fn parse_project_folders(body: &str) -> Vec<String> {
    let Ok(json) = serde_json::from_str::<Value>(body) else { return Vec::new() };
    json.as_array()
        .map(|projects| {
            projects
                .iter()
                .filter_map(|p| p.get("folder")?.as_str().map(str::to_owned))
                .filter(|folder| !folder.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

fn fetch_project_folders(info: &CoreInfo) -> Result<Vec<String>, String> {
    let body = ureq::get(&format!("{}/api/projects", info.core_url))
        .set("Authorization", &format!("Bearer {}", info.token))
        .timeout(Duration::from_secs(5))
        .call()
        .map_err(|e| format!("could not ask the core for the projects: {e}"))?
        .into_string()
        .map_err(|e| e.to_string())?;
    Ok(parse_project_folders(&body))
}

/// The folder to reveal, or why not.
pub fn checked_project_folder<'a>(path: &'a str, listed: &[String]) -> Result<&'a Path, String> {
    if !listed.iter().any(|folder| folder == path) {
        return Err("That folder is not one of your projects.".to_string());
    }
    let folder = Path::new(path);
    if folder.is_dir() {
        Ok(folder)
    } else {
        Err(format!("The folder {path} is not available (is the drive connected?)."))
    }
}

#[tauri::command]
#[allow(deprecated)] // the shell plugin's `open` is what this app already ships
pub async fn reveal_folder(
    app: AppHandle,
    state: State<'_, CoreState>,
    path: String,
) -> Result<(), String> {
    let info = state.wait(Duration::from_secs(5)).await?;
    let listed = tauri::async_runtime::spawn_blocking(move || fetch_project_folders(&info))
        .await
        .map_err(|e| e.to_string())??;
    checked_project_folder(&path, &listed)?;
    app.shell().open(path, None).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_every_folder_from_the_project_list() {
        let body = r#"[{"id":"general","folder":"/Users/x/SIRUS/General"},{"id":"p","folder":"/Users/x/code"},{"id":"q"}]"#;
        assert_eq!(parse_project_folders(body), ["/Users/x/SIRUS/General", "/Users/x/code"]);
    }

    #[test]
    fn an_odd_reply_lists_nothing() {
        assert!(parse_project_folders("not json").is_empty());
        assert!(parse_project_folders("{}").is_empty());
        assert!(parse_project_folders(r#"[{"folder":""}]"#).is_empty());
    }

    #[test]
    fn only_a_listed_real_directory_may_be_revealed() {
        let here = std::env::temp_dir();
        let text = here.to_str().unwrap().to_string();
        assert!(checked_project_folder(&text, &[text.clone()]).is_ok());
        assert!(checked_project_folder(&text, &["/elsewhere".to_string()]).is_err());
        let gone = "/definitely/not/here".to_string();
        assert!(checked_project_folder(&gone, &[gone.clone()]).is_err());
        let file = here.join("sirus-reveal-test-file");
        std::fs::write(&file, "x").unwrap();
        let file_text = file.to_str().unwrap().to_string();
        assert!(checked_project_folder(&file_text, &[file_text.clone()]).is_err());
        let _ = std::fs::remove_file(file);
    }
}
