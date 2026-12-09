// Remembers where the bubble was left: a small JSON file in the app config dir.
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, PhysicalPosition};

/// Physical pixels, as the window reports them.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Saved {
    pub x: i32,
    pub y: i32,
}

const FILE: &str = "bubble-position.json";
static GENERATION: AtomicU64 = AtomicU64::new(0);

fn path(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join(FILE))
}

pub fn load(app: &AppHandle) -> Option<PhysicalPosition<i32>> {
    let text = std::fs::read_to_string(path(app)?).ok()?;
    let saved: Saved = serde_json::from_str(&text).ok()?;
    let at = PhysicalPosition::new(saved.x, saved.y);
    on_a_monitor(app, at).then_some(at)
}

/// A saved spot is only reused if a screen still covers it (monitors get unplugged).
fn on_a_monitor(app: &AppHandle, at: PhysicalPosition<i32>) -> bool {
    app.available_monitors().unwrap_or_default().iter().any(|m| {
        let (p, s) = (m.position(), m.size());
        at.x >= p.x && at.y >= p.y && at.x < p.x + s.width as i32 && at.y < p.y + s.height as i32
    })
}

/// Save after the window has stopped moving for a moment (Moved fires continuously).
pub fn save_soon(app: &AppHandle, at: PhysicalPosition<i32>) {
    let ticket = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(500));
        if GENERATION.load(Ordering::SeqCst) != ticket {
            return;
        }
        let Some(file) = path(&app) else { return };
        if let Some(dir) = file.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Ok(json) = serde_json::to_string(&Saved { x: at.x, y: at.y }) {
            let _ = std::fs::write(file, json);
        }
    });
}
