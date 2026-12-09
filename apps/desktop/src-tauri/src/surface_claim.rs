// A companion app can claim the chat bar (see claim_parse.rs and the "surface-claim" contract).
// While a live claim exists SIRUS hides its own bar, frees its global shortcut and opens home
// instead; when the claim lapses everything is restored. Polled every 5 s.
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager};

use crate::claim_parse::live_claim;

const POLL: Duration = Duration::from_secs(5);
const CLAIMS_DIR: &str = "surface-claims";

/// The owner of the live claim, if any.
#[derive(Default)]
pub struct ClaimState {
    owner: Mutex<Option<String>>,
}

impl ClaimState {
    pub fn owner(&self) -> Option<String> {
        self.owner.lock().ok().and_then(|o| o.clone())
    }

    /// Record the latest owner and return the old one.
    fn replace(&self, next: Option<String>) -> Option<String> {
        self.owner.lock().map(|mut slot| std::mem::replace(&mut *slot, next)).unwrap_or(None)
    }
}

/// What changed between two polls.
#[derive(Debug, PartialEq, Eq)]
pub enum Transition {
    Claimed,
    Released,
    Unchanged,
}

pub fn transition(before: Option<&str>, after: Option<&str>) -> Transition {
    match (before.is_some(), after.is_some()) {
        (false, true) => Transition::Claimed,
        (true, false) => Transition::Released,
        _ => Transition::Unchanged,
    }
}

/// Where the claim files live: the SIRUS app data directory, then `surface-claims`.
pub fn claims_dir(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join(CLAIMS_DIR))
}

/// Every readable `*.json` in `dir`, in file-name order. Unreadable entries are skipped.
fn read_claim_files(dir: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut paths: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .collect();
    paths.sort();
    paths.iter().filter_map(|p| std::fs::read_to_string(p).ok()).collect()
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
        .unwrap_or(0)
}

/// The claim owner right now, read from disk.
pub fn current_owner(app: &AppHandle) -> Option<String> {
    let dir = claims_dir(app)?;
    live_claim(&read_claim_files(&dir), now_ms()).map(|c| c.owner)
}

/// One poll: read the files, record the owner, and act on a change.
pub fn poll_once(app: &AppHandle) {
    let state = app.state::<ClaimState>();
    let next = current_owner(app);
    let before = state.replace(next.clone());
    match transition(before.as_deref(), next.as_deref()) {
        Transition::Claimed => {
            crate::panels::hide_chatbar(app);
            crate::shortcut::suspend(app);
        }
        Transition::Released => crate::shortcut::resume(app),
        Transition::Unchanged => {}
    }
}

/// True (after opening home) when a companion owns the bar, so the caller should do nothing more.
pub fn redirect_to_home(app: &AppHandle) -> bool {
    let claimed = app.try_state::<ClaimState>().is_some_and(|s| s.owner().is_some());
    if claimed {
        crate::home::show(app);
    }
    claimed
}

pub fn start(app: &AppHandle) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut tick = tokio::time::interval(POLL);
        loop {
            tick.tick().await;
            let work = handle.clone();
            let _ = tauri::async_runtime::spawn_blocking(move || poll_once(&work)).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_owner_is_a_claim_and_none_after_some_is_a_release() {
        assert_eq!(transition(None, Some("A")), Transition::Claimed);
        assert_eq!(transition(Some("A"), None), Transition::Released);
    }

    #[test]
    fn staying_claimed_or_free_changes_nothing() {
        assert_eq!(transition(None, None), Transition::Unchanged);
        assert_eq!(transition(Some("A"), Some("A")), Transition::Unchanged);
        assert_eq!(transition(Some("A"), Some("B")), Transition::Unchanged);
    }

    #[test]
    fn state_remembers_the_owner_and_returns_the_previous_one() {
        let state = ClaimState::default();
        assert_eq!(state.owner(), None);
        assert_eq!(state.replace(Some("A".into())), None);
        assert_eq!(state.owner(), Some("A".to_owned()));
        assert_eq!(state.replace(None), Some("A".to_owned()));
    }

    #[test]
    fn only_json_files_are_read_in_name_order_and_a_missing_dir_is_empty() {
        let dir = std::env::temp_dir().join(format!("sirus-claims-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        std::fs::write(dir.join("b.json"), "two").expect("write");
        std::fs::write(dir.join("a.json"), "one").expect("write");
        std::fs::write(dir.join("c.txt"), "no").expect("write");
        assert_eq!(read_claim_files(&dir), ["one", "two"]);
        std::fs::remove_dir_all(&dir).expect("cleanup");
        assert!(read_claim_files(&dir).is_empty());
    }
}
