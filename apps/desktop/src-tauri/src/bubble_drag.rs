// Moving the bubble by hand.
//
// Why not `startDragging`: the web side only knows a press is a drag after the pointer has
// moved past a threshold (so a click still opens the chat bar). By then the event AppKit
// would hand to `performWindowDragWithEvent:` is a mouse-dragged event that arrives after an
// IPC round trip, on a non-activating panel. In practice the drag never started. Instead the
// web side reports how far the pointer has moved since the press (in screen points, from
// `PointerEvent.screenX/Y`) and the shell places the window at `start + delta`. Absolute
// placement from one fixed start point means lost or late messages can never accumulate drift.
use std::sync::Mutex;

use tauri::{AppHandle, Manager, PhysicalPosition, Position, State};

const BUBBLE: &str = "bubble";

/// Where the bubble was when the current drag began, and the screen scale at that time.
#[derive(Default)]
pub struct DragStore(Mutex<Option<(PhysicalPosition<i32>, f64)>>);

/// The new top-left corner for a drag of (dx, dy) logical points from `start`.
pub fn placed(start: PhysicalPosition<i32>, scale: f64, dx: f64, dy: f64) -> PhysicalPosition<i32> {
    let step = |d: f64| (d * scale).round() as i32;
    PhysicalPosition::new(start.x + step(dx), start.y + step(dy))
}

#[tauri::command]
pub fn bubble_drag_begin(app: AppHandle, store: State<'_, DragStore>) -> Result<(), String> {
    let window = app.get_webview_window(BUBBLE).ok_or("no bubble window")?;
    let start = window.outer_position().map_err(|e| e.to_string())?;
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    if let Ok(mut slot) = store.0.lock() {
        *slot = Some((start, scale));
    }
    Ok(())
}

#[tauri::command]
pub fn bubble_drag_move(app: AppHandle, store: State<'_, DragStore>, dx: f64, dy: f64) -> Result<(), String> {
    if !dx.is_finite() || !dy.is_finite() {
        return Err("bad drag delta".into());
    }
    let Some((start, scale)) = store.0.lock().ok().and_then(|slot| *slot) else {
        return Ok(()); // no drag in progress: a late message after the end, ignore it
    };
    let window = app.get_webview_window(BUBBLE).ok_or("no bubble window")?;
    window
        .set_position(Position::Physical(placed(start, scale, dx, dy)))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn bubble_drag_end(store: State<'_, DragStore>) {
    if let Ok(mut slot) = store.0.lock() {
        *slot = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn places_relative_to_the_start_in_physical_pixels() {
        let start = PhysicalPosition::new(100, 200);
        assert_eq!(placed(start, 2.0, 10.0, -5.0), PhysicalPosition::new(120, 190));
        assert_eq!(placed(start, 1.0, 0.4, 0.6), PhysicalPosition::new(100, 201));
    }
}
