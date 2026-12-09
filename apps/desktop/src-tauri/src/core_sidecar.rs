// The SIRUS core server, run as a child process. Its stdout prints exactly one
// line, `{"ready":true,"port":N,"token":"..."}`; we read it, keep `{coreUrl, token}`
// for the `core_info` command, and kill the child when the app quits.
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tauri_plugin_shell::{
    process::{CommandChild, CommandEvent},
    ShellExt,
};
use tokio::sync::watch;

/// What every webview needs to talk to the core.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreInfo {
    pub core_url: String,
    pub token: String,
}

#[derive(Deserialize)]
struct ReadyLine {
    ready: bool,
    port: u16,
    token: String,
}

type Ready = Option<Result<CoreInfo, String>>;

pub struct CoreState {
    child: Mutex<Option<CommandChild>>,
    ready: watch::Sender<Ready>,
}

impl CoreState {
    pub fn new() -> Self {
        Self { child: Mutex::new(None), ready: watch::channel(None).0 }
    }

    /// Stop the server. Called on quit; safe to call twice.
    pub fn kill(&self) {
        if let Some(child) = self.child.lock().ok().and_then(|mut c| c.take()) {
            let _ = child.kill();
        }
    }

    /// The core's address once it is up, if it is.
    pub fn info(&self) -> Option<CoreInfo> {
        self.ready.borrow().as_ref().and_then(|r| r.clone().ok())
    }

    /// Wait for the ready line (or a failure), up to `limit`.
    pub async fn wait(&self, limit: Duration) -> Result<CoreInfo, String> {
        let mut rx = self.ready.subscribe();
        let waited = tokio::time::timeout(limit, rx.wait_for(|v| v.is_some())).await;
        match waited {
            Ok(Ok(v)) => v.clone().unwrap_or_else(|| Err("core did not start".into())),
            Ok(Err(_)) => Err("core state closed".into()),
            Err(_) => Err("timed out waiting for the SIRUS core".into()),
        }
    }
}

/// The bundled core's file name, which is also what Activity Monitor shows. It must match
/// `externalBin` in `tauri.bundle.conf.json`. ("SIRUS Helper" is the computer-use helper.)
const SIDECAR: &str = "SIRUS Core";

/// How to start the core.
#[derive(Debug, PartialEq)]
enum Launch {
    /// `node <entry>`: a development checkout.
    DevEntry(PathBuf),
    /// The bundled single-executable server (`bundle.externalBin`).
    Sidecar,
}

/// Pure choice. `$SIRUS_SERVER_ENTRY` always wins. A debug build then tries the repo checkout it
/// was built from; a release build never does, so a shipped app runs its own sidecar.
fn choose_launch(release: bool, env_entry: Option<String>, repo_entry: Option<PathBuf>) -> Launch {
    match env_entry.filter(|p| !p.is_empty()) {
        Some(path) => Launch::DevEntry(PathBuf::from(path)),
        None if release => Launch::Sidecar,
        None => repo_entry.map_or(Launch::Sidecar, Launch::DevEntry),
    }
}

fn launch_choice() -> Launch {
    let repo = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../server/dist/bin.js");
    choose_launch(
        !cfg!(debug_assertions),
        std::env::var("SIRUS_SERVER_ENTRY").ok(),
        repo.canonicalize().ok(),
    )
}

/// Node for the dev entry: `$SIRUS_NODE`, a common install, else whatever `node` is on PATH.
fn node_binary() -> String {
    if let Ok(path) = std::env::var("SIRUS_NODE") {
        if !path.is_empty() {
            return path;
        }
    }
    ["/opt/homebrew/bin/node", "/usr/local/bin/node"]
        .iter()
        .find(|p| std::path::Path::new(p).exists())
        .map_or_else(|| "node".to_string(), |p| (*p).to_string())
}

fn server_args() -> Vec<String> {
    // `pnpm app:dev` loads the UI from the Vite server, which the core must allow (CORS).
    if cfg!(debug_assertions) {
        vec!["--dev-origin".into(), "http://localhost:5174".into()]
    } else {
        Vec::new()
    }
}

fn spawn_command(app: &AppHandle) -> Result<tauri_plugin_shell::process::Command, String> {
    let shell = app.shell();
    match launch_choice() {
        Launch::DevEntry(entry) => {
            let mut args = vec![entry.to_string_lossy().into_owned()];
            args.extend(server_args());
            Ok(shell.command(node_binary()).args(args))
        }
        // Packaged: a Node SEA binary declared in `bundle.externalBin` (see the README).
        Launch::Sidecar => shell
            .sidecar(SIDECAR)
            .map(|c| c.args(server_args()))
            .map_err(|e| format!("no core server found: {e}")),
    }
}

/// Parse one stdout line; only the ready line matters.
fn parse_ready(line: &str) -> Option<CoreInfo> {
    let parsed: ReadyLine = serde_json::from_str(line.trim()).ok()?;
    parsed.ready.then(|| CoreInfo {
        core_url: format!("http://127.0.0.1:{}", parsed.port),
        token: parsed.token,
    })
}

/// Start the server and watch its output. Returns at once; readiness arrives via `wait`.
pub fn spawn(app: &AppHandle) {
    let state = app.state::<CoreState>();
    let fail = |msg: String| {
        eprintln!("[sirus] {msg}");
        app.state::<CoreState>().ready.send_replace(Some(Err(msg)));
    };
    let (mut rx, child) = match spawn_command(app).and_then(|c| c.spawn().map_err(|e| e.to_string())) {
        Ok(pair) => pair,
        Err(msg) => return fail(format!("could not start the core: {msg}")),
    };
    if let Ok(mut slot) = state.child.lock() {
        *slot = Some(child);
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut pending = String::new();
        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stdout(bytes) => {
                    pending.push_str(&String::from_utf8_lossy(&bytes));
                    while let Some(at) = pending.find('\n') {
                        let line: String = pending.drain(..=at).collect();
                        if let Some(info) = parse_ready(&line) {
                            on_ready(&handle, info);
                        }
                    }
                }
                // Never log stdout (it holds the token); stderr is the server's own log.
                CommandEvent::Stderr(b) => eprint!("{}", String::from_utf8_lossy(&b)),
                CommandEvent::Terminated(p) => {
                    let state = handle.state::<CoreState>();
                    if state.info().is_none() {
                        state.ready.send_replace(Some(Err(format!("core exited early: {p:?}"))));
                    }
                }
                _ => {}
            }
        }
    });
}

fn on_ready(app: &AppHandle, info: CoreInfo) {
    app.state::<CoreState>().ready.send_replace(Some(Ok(info.clone())));
    // The token is never pushed into a page. Each webview asks for it with the `core_info`
    // command, so no script string ever carries it.
    crate::shortcut::sync_from_settings(app, info);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repo() -> Option<PathBuf> {
        Some(PathBuf::from("/repo/apps/server/dist/bin.js"))
    }

    #[test]
    fn env_entry_wins_in_both_builds() {
        for release in [true, false] {
            let got = choose_launch(release, Some("/x/bin.js".into()), repo());
            assert_eq!(got, Launch::DevEntry(PathBuf::from("/x/bin.js")));
        }
    }

    #[test]
    fn release_ignores_the_repo_checkout() {
        assert_eq!(choose_launch(true, None, repo()), Launch::Sidecar);
        assert_eq!(choose_launch(true, Some(String::new()), repo()), Launch::Sidecar);
    }

    #[test]
    fn debug_uses_the_repo_checkout_else_the_sidecar() {
        assert_eq!(
            choose_launch(false, None, repo()),
            Launch::DevEntry(PathBuf::from("/repo/apps/server/dist/bin.js"))
        );
        assert_eq!(choose_launch(false, None, None), Launch::Sidecar);
    }
}
