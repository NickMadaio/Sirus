// The quit prompt (Docs Q-04): "Unload <model> to free <size>? [Unload] [Keep loaded]".
//
// When the app is asked to quit, this looks at which models the core says SIRUS itself loaded
// (`ownedBySirus` in GET /api/models; the core only ever sets it for a model its own request
// cold-loaded, never for one that was already loaded). If there are none, the app quits at
// once. Otherwise it asks, natively, and unloads only what was said yes to, through the core
// (POST /api/models/unload, which refuses anything SIRUS did not load, or while a turn runs).
//
// "Keep loaded" is the default: closing the dialog keeps the model, and so does any failure.
use std::cell::Cell;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use crate::core_sidecar::{CoreInfo, CoreState};

/// The longest one request may take.
const WAIT: Duration = Duration::from_secs(10);
/// The longest all the requests of one quit may take together: the app must always be quittable.
const BUDGET: Duration = Duration::from_secs(15);
const SETTING_KEY: &str = "unloadOnQuit";

/// `started` while the prompt runs; `finished` after it, so the exit it asks for is let through.
#[derive(Default)]
pub struct QuitState {
    started: AtomicBool,
    finished: AtomicBool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct OwnedModel {
    pub name: String,
    pub bytes: u64,
}

/// What is left of the time the requests of one quit may use. Time spent in dialogs, waiting for
/// the user, is not counted: only requests are.
pub struct Budget {
    left: Cell<Duration>,
}

impl Budget {
    pub fn new(total: Duration) -> Self {
        Self { left: Cell::new(total) }
    }

    /// How long the next request may take, or `None` when the time is used up.
    pub fn timeout(&self) -> Option<Duration> {
        let left = self.left.get();
        if left.is_zero() { None } else { Some(left.min(WAIT)) }
    }

    pub fn spend(&self, used: Duration) {
        self.left.set(self.left.get().saturating_sub(used));
    }
}

/// Runs the closure when dropped, which includes unwinding from a panic.
struct OnDrop<F: FnMut()>(F);

impl<F: FnMut()> Drop for OnDrop<F> {
    fn drop(&mut self) {
        (self.0)();
    }
}

/// The saved "when I quit" choice.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Remembered {
    Ask,
    Unload,
    Keep,
}

impl Remembered {
    pub fn parse(settings: &Value) -> Self {
        match settings.get(SETTING_KEY).and_then(Value::as_str) {
            Some("unload") => Self::Unload,
            Some("keep") => Self::Keep,
            _ => Self::Ask,
        }
    }

    fn word(self) -> &'static str {
        match self {
            Self::Ask => "ask",
            Self::Unload => "unload",
            Self::Keep => "keep",
        }
    }
}

/// What to do about the owned models that are loaded.
#[derive(Debug, PartialEq)]
pub enum Plan {
    /// Nothing of SIRUS's is loaded, or the user chose to keep: quit now.
    QuitNow,
    /// The user chose to always unload.
    Unload,
    /// Ask first.
    Ask,
}

pub fn plan(owned: &[OwnedModel], remembered: Remembered) -> Plan {
    if owned.is_empty() {
        return Plan::QuitNow;
    }
    match remembered {
        Remembered::Keep => Plan::QuitNow,
        Remembered::Unload => Plan::Unload,
        Remembered::Ask => Plan::Ask,
    }
}

/// The models SIRUS loaded and that are still loaded, from the body of `GET /api/models`.
pub fn parse_owned(body: &str) -> Vec<OwnedModel> {
    let Ok(Value::Array(items)) = serde_json::from_str::<Value>(body) else { return Vec::new() };
    items
        .iter()
        .filter(|m| m.get("ownedBySirus").and_then(Value::as_bool) == Some(true))
        .filter(|m| m.get("loaded").and_then(Value::as_bool) == Some(true))
        .filter_map(|m| {
            let name = m.get("name")?.as_str()?.to_owned();
            let bytes = m
                .get("loadedBytes")
                .and_then(Value::as_u64)
                .or_else(|| m.get("sizeBytes").and_then(Value::as_u64))
                .unwrap_or(0);
            Some(OwnedModel { name, bytes })
        })
        .collect()
}

/// "20 GB", "800 MB": decimal units, one decimal only when it helps.
pub fn format_bytes(bytes: u64) -> String {
    const GB: f64 = 1_000_000_000.0;
    const MB: f64 = 1_000_000.0;
    let value = bytes as f64;
    if value >= GB {
        let gb = value / GB;
        if gb >= 10.0 { format!("{gb:.0} GB") } else { format!("{gb:.1} GB") }
    } else {
        format!("{:.0} MB", (value / MB).max(1.0))
    }
}

/// The question: one model by name, several as a count with the names.
pub fn question(owned: &[OwnedModel]) -> String {
    let total: u64 = owned.iter().map(|m| m.bytes).sum();
    let free = format_bytes(total);
    match owned {
        [one] => format!("Unload {} to free {free}?", one.name),
        many => {
            let names: Vec<&str> = many.iter().map(|m| m.name.as_str()).collect();
            format!("Unload {} models ({}) to free {free}?", many.len(), names.join(", "))
        }
    }
}

/// The settings with the quit choice changed, everything else untouched.
pub fn with_choice(mut settings: Value, choice: Remembered) -> Value {
    if let Value::Object(map) = &mut settings {
        map.insert(SETTING_KEY.to_owned(), json!(choice.word()));
    }
    settings
}

fn timed<T>(budget: &Budget, call: impl FnOnce(Duration) -> Result<T, String>) -> Result<T, String> {
    let Some(timeout) = budget.timeout() else { return Err("out of time".to_owned()) };
    let started = Instant::now();
    let result = call(timeout);
    budget.spend(started.elapsed());
    result
}

fn get(info: &CoreInfo, budget: &Budget, path: &str) -> Result<String, String> {
    timed(budget, |timeout| {
        ureq::get(&format!("{}{path}", info.core_url))
            .set("Authorization", &format!("Bearer {}", info.token))
            .timeout(timeout)
            .call()
            .map_err(|e| e.to_string())?
            .into_string()
            .map_err(|e| e.to_string())
    })
}

fn send(info: &CoreInfo, budget: &Budget, method: &str, path: &str, body: &Value) -> Result<(), String> {
    timed(budget, |timeout| {
        ureq::request(method, &format!("{}{path}", info.core_url))
            .set("Authorization", &format!("Bearer {}", info.token))
            .set("Content-Type", "application/json")
            .timeout(timeout)
            .send_string(&body.to_string())
            .map(|_| ())
            .map_err(|e| e.to_string())
    })
}

fn read_settings(info: &CoreInfo, budget: &Budget) -> Value {
    get(info, budget, "/api/settings").ok().and_then(|b| serde_json::from_str(&b).ok()).unwrap_or(Value::Null)
}

fn remember(info: &CoreInfo, budget: &Budget, choice: Remembered) {
    let settings = read_settings(info, budget);
    if settings.is_object() {
        if let Err(e) = send(info, budget, "PUT", "/api/settings", &with_choice(settings, choice)) {
            eprintln!("[sirus] could not save the quit choice: {e}");
        }
    }
}

fn unload_all(info: &CoreInfo, budget: &Budget, owned: &[OwnedModel]) {
    for model in owned {
        // The core refuses anything SIRUS did not load, or while a chat is running.
        if let Err(e) = send(info, budget, "POST", "/api/models/unload", &json!({ "model": model.name })) {
            eprintln!("[sirus] {} was left loaded: {e}", model.name);
        }
    }
}

/// True when the user said yes to unloading.
fn ask_unload(app: &AppHandle, owned: &[OwnedModel]) -> bool {
    app.dialog()
        .message(format!("{}\n\nSIRUS loaded this model itself. Other apps' models are never touched.", question(owned)))
        .title("Quit SIRUS")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom("Unload".into(), "Keep loaded".into()))
        .blocking_show()
}

fn ask_remember(app: &AppHandle, unload: bool) -> bool {
    let what = if unload { "unload" } else { "keep loaded" };
    app.dialog()
        .message(format!(
            "Always {what} next time, without asking?\n\nYou can change this in Settings."
        ))
        .title("Remember my choice")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom("Remember".into(), "Ask me next time".into()))
        .blocking_show()
}

fn run_prompt(app: &AppHandle, info: &CoreInfo) {
    let budget = Budget::new(BUDGET);
    let owned = get(info, &budget, "/api/models").map(|body| parse_owned(&body)).unwrap_or_default();
    let remembered = Remembered::parse(&read_settings(info, &budget));
    match plan(&owned, remembered) {
        Plan::QuitNow => {}
        Plan::Unload => unload_all(info, &budget, &owned),
        Plan::Ask => {
            let unload = ask_unload(app, &owned);
            if unload {
                unload_all(info, &budget, &owned);
            }
            if ask_remember(app, unload) {
                remember(info, &budget, if unload { Remembered::Unload } else { Remembered::Keep });
            }
        }
    }
}

/// Called when an explicit quit is requested. Returns true when it took over (the caller must
/// then prevent the exit; this exits the app again once it is done), false to quit right now.
pub fn begin(app: &AppHandle) -> bool {
    let state = app.state::<QuitState>();
    if state.finished.load(Ordering::SeqCst) {
        return false;
    }
    // Without a running core there is nothing to ask about.
    let Some(info) = app.state::<CoreState>().info() else { return false };
    if state.started.swap(true, Ordering::SeqCst) {
        return true; // the question is already on screen
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        // Whatever happens below, even a panic, the app goes on to exit.
        let _exit = OnDrop(|| {
            handle.state::<QuitState>().finished.store(true, Ordering::SeqCst);
            handle.exit(0);
        });
        run_prompt(&handle, &info);
    });
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn model(name: &str, bytes: u64) -> OwnedModel {
        OwnedModel { name: name.into(), bytes }
    }

    #[test]
    fn only_models_sirus_loaded_and_still_loaded_are_listed() {
        let body = r#"[
          {"name":"mine","loaded":true,"ownedBySirus":true,"loadedBytes":20000000000,"sizeBytes":19000000000},
          {"name":"theirs","loaded":true,"ownedBySirus":false,"sizeBytes":5},
          {"name":"gone","loaded":false,"ownedBySirus":true,"sizeBytes":5},
          {"name":"old-server","loaded":true,"sizeBytes":5},
          {"name":"no-bytes","loaded":true,"ownedBySirus":true}
        ]"#;
        assert_eq!(parse_owned(body), vec![model("mine", 20_000_000_000), model("no-bytes", 0)]);
    }

    #[test]
    fn an_odd_reply_lists_nothing_so_the_app_just_quits() {
        assert!(parse_owned("not json").is_empty());
        assert!(parse_owned("{}").is_empty());
        assert!(parse_owned("[]").is_empty());
        assert!(parse_owned(r#"[{"ownedBySirus":true,"loaded":true}]"#).is_empty());
    }

    #[test]
    fn plans_follow_what_is_owned_and_what_was_remembered() {
        let owned = [model("a", 1)];
        assert_eq!(plan(&[], Remembered::Unload), Plan::QuitNow);
        assert_eq!(plan(&[], Remembered::Ask), Plan::QuitNow);
        assert_eq!(plan(&owned, Remembered::Ask), Plan::Ask);
        assert_eq!(plan(&owned, Remembered::Unload), Plan::Unload);
        assert_eq!(plan(&owned, Remembered::Keep), Plan::QuitNow);
    }

    #[test]
    fn reads_the_remembered_choice_and_defaults_to_asking() {
        assert_eq!(Remembered::parse(&json!({"unloadOnQuit":"unload"})), Remembered::Unload);
        assert_eq!(Remembered::parse(&json!({"unloadOnQuit":"keep"})), Remembered::Keep);
        assert_eq!(Remembered::parse(&json!({"unloadOnQuit":"ask"})), Remembered::Ask);
        assert_eq!(Remembered::parse(&json!({"unloadOnQuit":"bogus"})), Remembered::Ask);
        assert_eq!(Remembered::parse(&json!({})), Remembered::Ask);
        assert_eq!(Remembered::parse(&Value::Null), Remembered::Ask);
    }

    #[test]
    fn words_the_question_for_one_model_and_for_several() {
        assert_eq!(question(&[model("qwen3:32b", 19_800_000_000)]), "Unload qwen3:32b to free 20 GB?");
        assert_eq!(
            question(&[model("a", 2_500_000_000), model("b", 800_000_000)]),
            "Unload 2 models (a, b) to free 3.3 GB?"
        );
    }

    #[test]
    fn sizes_use_decimal_units() {
        assert_eq!(format_bytes(0), "1 MB");
        assert_eq!(format_bytes(800_000_000), "800 MB");
        assert_eq!(format_bytes(2_500_000_000), "2.5 GB");
        assert_eq!(format_bytes(42_600_000_000), "43 GB");
    }

    #[test]
    fn the_requests_of_one_quit_share_a_deadline() {
        let budget = Budget::new(Duration::from_secs(15));
        assert_eq!(budget.timeout(), Some(Duration::from_secs(10)));
        budget.spend(Duration::from_secs(8));
        assert_eq!(budget.timeout(), Some(Duration::from_secs(7)));
        budget.spend(Duration::from_secs(60));
        assert_eq!(budget.timeout(), None);
    }

    #[test]
    fn a_request_with_no_time_left_fails_without_being_made() {
        let budget = Budget::new(Duration::ZERO);
        let result = timed(&budget, |_| -> Result<(), String> { panic!("must not run") });
        assert!(result.is_err());
    }

    #[test]
    fn the_exit_still_happens_when_the_prompt_panics() {
        use std::sync::atomic::AtomicBool;
        static EXITED: AtomicBool = AtomicBool::new(false);
        let outcome = std::panic::catch_unwind(|| {
            let _exit = OnDrop(|| EXITED.store(true, Ordering::SeqCst));
            panic!("the prompt broke");
        });
        assert!(outcome.is_err());
        assert!(EXITED.load(Ordering::SeqCst));
    }

    #[test]
    fn saving_a_choice_changes_only_that_key() {
        let before = json!({"shortcut":"x","unloadOnQuit":"ask","orchestrator":false});
        let after = with_choice(before.clone(), Remembered::Unload);
        assert_eq!(after, json!({"shortcut":"x","unloadOnQuit":"unload","orchestrator":false}));
        assert_eq!(with_choice(Value::Null, Remembered::Keep), Value::Null);
    }
}
