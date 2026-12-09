// "Show in Finder" for a project's folder or the user's skills.
//
// The page names a folder, but this opens it only if the core lists it: as a project's folder
// (GET /api/projects), as a skill's folder, or as the folder the user's own skills live in
// (GET /api/skills), and it is a real directory (a skills folder: not a link), so a compromised page cannot use the command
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

/// Every folder in the body of `GET /api/skills` (`{ globalDir, skills: [...] }`): the folder the
/// user's own skills live in, and each listed skill's own folder. Nothing is inferred from them.
pub fn parse_skill_folders(body: &str) -> Vec<String> {
    let Ok(json) = serde_json::from_str::<Value>(body) else { return Vec::new() };
    let global = json.get("globalDir").and_then(Value::as_str);
    let skills = json.get("skills").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    global
        .into_iter()
        .chain(skills.iter().filter_map(|skill| skill.get("folder").and_then(Value::as_str)))
        .filter(|folder| !folder.is_empty())
        .map(str::to_owned)
        .collect()
}

/// The folders the core lists, by kind: a skill folder may not be (or sit behind) a link.
#[derive(Default)]
pub struct Listed {
    pub projects: Vec<String>,
    pub skills: Vec<String>,
}

fn fetch_listed(
    info: &CoreInfo,
    route: &str,
    parse: fn(&str) -> Vec<String>,
) -> Result<Vec<String>, String> {
    let body = ureq::get(&format!("{}{route}", info.core_url))
        .set("Authorization", &format!("Bearer {}", info.token))
        .timeout(Duration::from_secs(5))
        .call()
        .map_err(|e| format!("could not ask the core for {route}: {e}"))?
        .into_string()
        .map_err(|e| e.to_string())?;
    Ok(parse(&body))
}

/// The project folders and the skills folders the core lists. A skills list that cannot be read
/// does not stop a project folder from opening.
fn fetch_revealable(info: &CoreInfo) -> Result<Listed, String> {
    let projects = fetch_listed(info, "/api/projects", parse_project_folders)?;
    let skills = fetch_listed(info, "/api/skills", parse_skill_folders).unwrap_or_default();
    Ok(Listed { projects, skills })
}

/// The folder to reveal, or why not. A project folder must be listed and a directory. A skills
/// folder must be exactly one the core listed, a directory, and its real path must be the listed
/// one, so a link (or a link in its path) is refused.
pub fn checked_folder<'a>(path: &'a str, listed: &Listed) -> Result<&'a Path, String> {
    let folder = Path::new(path);
    let is_project = listed.projects.iter().any(|entry| entry == path);
    let is_skills = listed.skills.iter().any(|entry| entry == path);
    if !is_project && !is_skills {
        return Err("That folder is not one of your projects or skills.".to_string());
    }
    if !folder.is_dir() {
        return Err(format!("The folder {path} is not available (is the drive connected?)."));
    }
    if !is_project && std::fs::canonicalize(folder).ok().as_deref() != Some(folder) {
        return Err("That skills folder is a link, so it was not opened.".to_string());
    }
    Ok(folder)
}

#[tauri::command]
#[allow(deprecated)] // the shell plugin's `open` is what this app already ships
pub async fn reveal_folder(
    app: AppHandle,
    state: State<'_, CoreState>,
    path: String,
) -> Result<(), String> {
    let info = state.wait(Duration::from_secs(5)).await?;
    let listed = tauri::async_runtime::spawn_blocking(move || fetch_revealable(&info))
        .await
        .map_err(|e| e.to_string())??;
    checked_folder(&path, &listed)?;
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
    fn reads_the_global_folder_and_each_skill_folder_and_nothing_else() {
        let body = r#"{"globalDir":"/Users/x/SIRUS/Skills","skills":[
            {"name":"a","source":"global","folder":"/Users/x/SIRUS/Skills/a"},
            {"name":"b","source":"project","folder":"/code/app/.sirus/skills/b"},
            {"name":"c","source":"global","folder":""},
            {"name":"d"}
        ]}"#;
        assert_eq!(
            parse_skill_folders(body),
            ["/Users/x/SIRUS/Skills", "/Users/x/SIRUS/Skills/a", "/code/app/.sirus/skills/b"]
        );
    }

    #[test]
    fn a_fresh_install_still_lists_the_global_folder() {
        assert_eq!(
            parse_skill_folders(r#"{"globalDir":"/Users/x/SIRUS/Skills","skills":[]}"#),
            ["/Users/x/SIRUS/Skills"]
        );
    }

    #[test]
    fn an_odd_skills_reply_lists_nothing() {
        assert!(parse_skill_folders("nope").is_empty());
        assert!(parse_skill_folders("{}").is_empty());
        assert!(parse_skill_folders(r#"[{"source":"global","folder":"/x/Skills/a"}]"#).is_empty());
        assert!(parse_skill_folders(r#"{"globalDir":""}"#).is_empty());
    }

    #[test]
    fn an_odd_reply_lists_nothing() {
        assert!(parse_project_folders("not json").is_empty());
        assert!(parse_project_folders("{}").is_empty());
        assert!(parse_project_folders(r#"[{"folder":""}]"#).is_empty());
    }

    fn real_temp() -> std::path::PathBuf {
        std::fs::canonicalize(std::env::temp_dir()).unwrap()
    }

    #[test]
    fn only_a_listed_real_directory_may_be_revealed() {
        let here = real_temp();
        let text = here.to_str().unwrap().to_string();
        let projects = Listed { projects: vec![text.clone()], skills: vec![] };
        assert!(checked_folder(&text, &projects).is_ok());
        let elsewhere = Listed { projects: vec!["/elsewhere".to_string()], skills: vec![] };
        assert!(checked_folder(&text, &elsewhere).is_err());
        let gone = "/definitely/not/here".to_string();
        let listed_gone = Listed { projects: vec![gone.clone()], skills: vec![] };
        assert!(checked_folder(&gone, &listed_gone).is_err());
        let file = here.join("sirus-reveal-test-file");
        std::fs::write(&file, "x").unwrap();
        let file_text = file.to_str().unwrap().to_string();
        let listed_file = Listed { projects: vec![file_text.clone()], skills: vec![] };
        assert!(checked_folder(&file_text, &listed_file).is_err());
        let _ = std::fs::remove_file(file);
    }

    #[test]
    fn a_skills_folder_is_opened_only_when_listed_exactly() {
        let dir = real_temp().join("sirus-reveal-skills-exact");
        std::fs::create_dir_all(dir.join("a")).unwrap();
        let text = dir.to_str().unwrap().to_string();
        let child = dir.join("a").to_str().unwrap().to_string();
        let listed = Listed { projects: vec![], skills: vec![text.clone()] };
        assert!(checked_folder(&text, &listed).is_ok());
        // A folder inside a listed one, or the parent of a listed one, is not listed.
        assert!(checked_folder(&child, &listed).is_err());
        let parent = real_temp().to_str().unwrap().to_string();
        assert!(checked_folder(&parent, &listed).is_err());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[cfg(unix)]
    #[test]
    fn a_linked_skills_folder_is_refused() {
        let base = real_temp().join("sirus-reveal-skills-link");
        let real = base.join("real");
        let link = base.join("link");
        std::fs::create_dir_all(&real).unwrap();
        let _ = std::fs::remove_file(&link);
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let text = link.to_str().unwrap().to_string();
        let listed = Listed { projects: vec![], skills: vec![text.clone()] };
        assert!(checked_folder(&text, &listed).is_err());
        let real_text = real.to_str().unwrap().to_string();
        let listed_real = Listed { projects: vec![], skills: vec![real_text.clone()] };
        assert!(checked_folder(&real_text, &listed_real).is_ok());
        let _ = std::fs::remove_dir_all(base);
    }
}
