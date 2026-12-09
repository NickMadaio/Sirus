// Remembers where the bubble was left: a small JSON file in the app config dir.
//
// Everything here is in logical points. tauri-nspanel's `PanelBuilder::position` places the
// panel in points even when given `Position::Physical`, so physical pixels put the bubble at
// twice the distance on a Retina screen, off the right edge (found in testing: x 3240 on a
// 1728-point display). Positions are converted to points on save and stay in points.
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, LogicalPosition, Manager, Monitor, PhysicalPosition};

/// Logical points (top-left corner of the bubble).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Saved {
    pub x: f64,
    pub y: f64,
}

/// A new name: files from before the switch to points held physical pixels.
const FILE: &str = "bubble-place.json";
static GENERATION: AtomicU64 = AtomicU64::new(0);

/// A screen's area in points: (x, y, width, height).
pub type Area = (f64, f64, f64, f64);

fn path(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join(FILE))
}

fn area_of(m: &Monitor) -> Area {
    let s = m.scale_factor();
    let (p, z) = (m.position(), m.size());
    (p.x as f64 / s, p.y as f64 / s, z.width as f64 / s, z.height as f64 / s)
}

pub fn monitor_areas(app: &AppHandle) -> Vec<Area> {
    app.available_monitors().unwrap_or_default().iter().map(area_of).collect()
}

/// A spot is only reused if a screen still shows the whole bubble (monitors get unplugged).
pub fn fits(at: Saved, size: f64, areas: &[Area]) -> bool {
    areas.iter().any(|&(x, y, w, h)| {
        at.x >= x && at.y >= y && at.x + size <= x + w && at.y + size <= y + h
    })
}

/// Top right of a screen, a little below the menu bar.
pub fn top_right(area: Area, size: f64) -> LogicalPosition<f64> {
    let (x, y, w, _) = area;
    LogicalPosition::new(x + w - size - 36.0, y + 72.0)
}

pub fn load(app: &AppHandle, size: f64) -> Option<LogicalPosition<f64>> {
    let text = std::fs::read_to_string(path(app)?).ok()?;
    let saved: Saved = serde_json::from_str(&text).ok()?;
    fits(saved, size, &monitor_areas(app)).then(|| LogicalPosition::new(saved.x, saved.y))
}

/// Save after the window has stopped moving for a moment (Moved fires continuously).
pub fn save_soon(app: &AppHandle, at: PhysicalPosition<i32>, scale: f64) {
    let ticket = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let place = Saved { x: at.x as f64 / scale, y: at.y as f64 / scale };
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
        if let Ok(json) = serde_json::to_string(&place) {
            let _ = std::fs::write(file, json);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const RETINA: Area = (0.0, 0.0, 1728.0, 1117.0);

    #[test]
    fn the_default_spot_is_on_screen_in_points() {
        let at = top_right(RETINA, 72.0);
        assert_eq!((at.x, at.y), (1620.0, 72.0));
        assert!(fits(Saved { x: at.x, y: at.y }, 72.0, &[RETINA]));
    }

    #[test]
    fn a_spot_off_every_screen_is_not_reused() {
        assert!(!fits(Saved { x: 3240.0, y: 144.0 }, 72.0, &[RETINA]));
        assert!(!fits(Saved { x: 1700.0, y: 10.0 }, 72.0, &[RETINA]));
        let second: Area = (1728.0, 0.0, 1920.0, 1080.0);
        assert!(fits(Saved { x: 3240.0, y: 144.0 }, 72.0, &[RETINA, second]));
    }
}
