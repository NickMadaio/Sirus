// macOS NSPanel for the chat bar (key-capable but non-activating, Spotlight style), floating at
// the bottom of the screen the mouse is on and growing upward.
use std::sync::{Mutex, MutexGuard};

use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Monitor, Position, Size, WebviewUrl,
};
use tauri_nspanel::{
    tauri_panel, CollectionBehavior, ManagerExt, PanelBuilder, PanelLevel, StyleMask,
};

use crate::chatbar_frame::{self as geometry, Anchor, ApplyOrder, MonitorSpec, PhysicalRect, Rect};

tauri_panel! {
    panel!(ChatBarPanel {
        config: {
            can_become_key_window: true,
            can_become_main_window: false,
            is_floating_panel: true
        }
    })
}

const CHATBAR: &str = "chatbar";
/// Tells the chat bar page to focus its input (the page also re-focuses on blur).
const SHOWN_EVENT: &str = "sirus://chatbar-shown";
const HIDDEN_EVENT: &str = "sirus://chatbar-hidden";
/// Used until the first show picks a real screen.
const FALLBACK_SCREEN_WIDTH: f64 = 1280.0;

/// The anchor chosen at the last show, the height the page last asked for, and the height the
/// window currently has (to order the resize so the bottom edge stays still).
struct Placement {
    anchor: Option<Anchor>,
    height: f64,
    applied: f64,
}

static PLACEMENT: Mutex<Placement> =
    Mutex::new(Placement { anchor: None, height: geometry::MIN_HEIGHT, applied: geometry::MIN_HEIGHT });

/// The placement state. A poisoned lock is reported and recovered: the data is plain values.
fn placement() -> MutexGuard<'static, Placement> {
    PLACEMENT.lock().unwrap_or_else(|poisoned| {
        eprintln!("sirus chatbar: placement lock was poisoned, recovering");
        poisoned.into_inner()
    })
}

fn report<T, E: std::fmt::Display>(what: &str, result: Result<T, E>) {
    if let Err(e) = result {
        eprintln!("sirus chatbar: {what} failed: {e}");
    }
}

fn overlay_behavior() -> CollectionBehavior {
    CollectionBehavior::new()
        .can_join_all_spaces()
        .full_screen_auxiliary()
        .stationary()
        .ignores_cycle()
}

pub fn create_panels(app: &AppHandle) -> tauri::Result<()> {
    let guard_handle = app.clone();
    PanelBuilder::<_, ChatBarPanel>::new(app, CHATBAR)
        .url(WebviewUrl::App("chatbar.html".into()))
        .title("SIRUS chat bar")
        .size(Size::Logical(LogicalSize::new(
            geometry::window_width(FALLBACK_SCREEN_WIDTH),
            geometry::MIN_HEIGHT,
        )))
        .level(PanelLevel::Status)
        .transparent(true)
        // The native shadow traces the rectangular window, not the rounded card: the page draws
        // its own.
        .has_shadow(false)
        .style_mask(StyleMask::empty().borderless().nonactivating_panel())
        .collection_behavior(overlay_behavior())
        .with_window(move |w| {
            w.on_new_window(crate::guard::deny_new_window(guard_handle))
                .decorations(false)
                .transparent(true)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .visible(false)
        })
        .build()?;
    // Hidden until the shortcut or the tray shows it.
    Ok(())
}

fn monitor_spec(m: &Monitor) -> MonitorSpec {
    let rect = |p: &tauri::PhysicalPosition<i32>, s: &tauri::PhysicalSize<u32>| PhysicalRect {
        x: p.x,
        y: p.y,
        width: s.width,
        height: s.height,
    };
    let work = m.work_area();
    MonitorSpec {
        bounds: rect(m.position(), m.size()),
        work_area: rect(&work.position, &work.size),
        scale: m.scale_factor(),
    }
}

/// The screen under the mouse, else the primary one.
fn target_monitor(app: &AppHandle) -> Option<Monitor> {
    let primary = app.primary_monitor().ok().flatten();
    let monitors = app.available_monitors().unwrap_or_default();
    let under_cursor = match (app.cursor_position(), &primary) {
        (Ok(at), Some(p)) => {
            let specs: Vec<MonitorSpec> = monitors.iter().map(monitor_spec).collect();
            geometry::pick_monitor((at.x, at.y), p.scale_factor(), &specs)
                .and_then(|i| monitors.get(i).cloned())
        }
        _ => None,
    };
    under_cursor.or(primary)
}

/// The visible area (without menu bar and Dock) of the screen the bar should appear on.
fn visible_area(app: &AppHandle) -> Option<Rect> {
    target_monitor(app).map(|m| geometry::visible_logical(&monitor_spec(&m)))
}

/// Move and resize so the bottom edge never jumps: position first when growing, size first
/// otherwise. (Neither tauri nor tauri-nspanel offers a single set-frame call.)
fn apply_frame(app: &AppHandle, anchor: Anchor, height: f64) {
    let Some(window) = app.get_webview_window(CHATBAR) else {
        eprintln!("sirus chatbar: apply_frame skipped, the chatbar window does not exist");
        return;
    };
    let frame = geometry::frame(anchor, height);
    let order = geometry::apply_order(placement().applied, frame.height);
    let size = || {
        report(
            "set_size",
            window.set_size(Size::Logical(LogicalSize::new(frame.width, frame.height))),
        )
    };
    let position = || {
        report(
            "set_position",
            window.set_position(Position::Logical(LogicalPosition::new(frame.x, frame.y))),
        )
    };
    match order {
        ApplyOrder::PositionFirst => {
            position();
            size();
        }
        ApplyOrder::SizeFirst => {
            size();
            position();
        }
    }
    placement().applied = frame.height;
}

/// A show places the window at the page's last reported height (the page reports only when its
/// size changes, so a fixed base height would leave the card hanging off the bottom until the
/// next resize made it jump).
fn place_for_show(app: &AppHandle) {
    let Some(area) = visible_area(app) else {
        eprintln!("sirus chatbar: no monitor found, leaving the bar where it was");
        return;
    };
    let anchor = geometry::anchor(area);
    let height = {
        let mut state = placement();
        state.anchor = Some(anchor);
        geometry::show_height(state.height)
    };
    apply_frame(app, anchor, height);
}

/// AppKit calls must run on the main thread; these are safe to call from any thread.
pub fn toggle_chatbar(app: &AppHandle) {
    if crate::surface_claim::redirect_to_home(app) {
        return;
    }
    run_on_main(app, |app| {
        let visible = app.get_webview_panel(CHATBAR).map(|p| p.is_visible()).unwrap_or(false);
        if visible { hide_chatbar_now(app) } else { show_chatbar_now(app) }
    });
}

/// True while the chat bar is up. Call on the main thread (a sync command runs there).
pub fn chatbar_visible(app: &AppHandle) -> bool {
    app.get_webview_panel(CHATBAR).map(|p| p.is_visible()).unwrap_or(false)
}

pub fn show_chatbar(app: &AppHandle) {
    if crate::surface_claim::redirect_to_home(app) {
        return;
    }
    run_on_main(app, show_chatbar_now);
}

pub fn hide_chatbar(app: &AppHandle) {
    run_on_main(app, hide_chatbar_now);
}

fn run_on_main(app: &AppHandle, work: impl FnOnce(&AppHandle) + Send + 'static) {
    let handle = app.clone();
    report("run_on_main_thread", app.run_on_main_thread(move || work(&handle)));
}

fn show_chatbar_now(app: &AppHandle) {
    place_for_show(app);
    let Ok(panel) = app.get_webview_panel(CHATBAR) else {
        eprintln!("sirus chatbar: show skipped, the chatbar panel does not exist");
        return;
    };
    panel.show_and_make_key();
    report("emit shown event", app.emit_to(CHATBAR, SHOWN_EVENT, ()));
}

fn hide_chatbar_now(app: &AppHandle) {
    if let Ok(panel) = app.get_webview_panel(CHATBAR) {
        panel.hide();
        report("emit hidden event", app.emit_to(CHATBAR, HIDDEN_EVENT, ()));
    }
}

/// The page measures its content and asks for a matching window height. The bottom edge stays
/// where it is, so the bar grows upward.
pub fn set_chatbar_height(app: &AppHandle, height: f64) {
    let clamped = height.clamp(geometry::MIN_HEIGHT, geometry::MAX_HEIGHT);
    let anchor = {
        let mut state = placement();
        state.height = clamped;
        state.anchor
    };
    if let Some(anchor) = anchor {
        apply_frame(app, anchor, clamped);
    }
}
