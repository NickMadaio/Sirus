// macOS NSPanel windows via tauri-nspanel: the bubble (non-activating, all Spaces, over
// full-screen apps) and the chat bar (key-capable but non-activating, Spotlight style).
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Size,
    WebviewUrl, WindowEvent,
};
use tauri_nspanel::{
    tauri_panel, CollectionBehavior, ManagerExt, PanelBuilder, PanelLevel, StyleMask,
};

tauri_panel! {
    panel!(BubblePanel {
        config: {
            can_become_key_window: false,
            can_become_main_window: false,
            is_floating_panel: true
        }
    })
    panel!(ChatBarPanel {
        config: {
            can_become_key_window: true,
            can_become_main_window: false,
            is_floating_panel: true
        }
    })
}

const BUBBLE: &str = "bubble";
const CHATBAR: &str = "chatbar";
const BUBBLE_SIZE: f64 = 72.0;
const CHATBAR_WIDTH: f64 = 560.0;
const CHATBAR_MIN_HEIGHT: f64 = 110.0;
const CHATBAR_MAX_HEIGHT: f64 = 640.0;
/// Tells the chat bar page to focus its input (the page also re-focuses on blur).
const SHOWN_EVENT: &str = "sirus://chatbar-shown";
const HIDDEN_EVENT: &str = "sirus://chatbar-hidden";

fn overlay_behavior() -> CollectionBehavior {
    CollectionBehavior::new()
        .can_join_all_spaces()
        .full_screen_auxiliary()
        .stationary()
        .ignores_cycle()
}

/// First launch: top right of the main display, a little below the menu bar (in points).
fn default_bubble_position(app: &AppHandle) -> LogicalPosition<f64> {
    let area = app.primary_monitor().ok().flatten().map(|m| {
        let s = m.scale_factor();
        let (p, z) = (m.position(), m.size());
        (p.x as f64 / s, p.y as f64 / s, z.width as f64 / s, z.height as f64 / s)
    });
    crate::position::top_right(area.unwrap_or((0.0, 0.0, 1280.0, 800.0)), BUBBLE_SIZE)
}

pub fn create_panels(app: &AppHandle) -> tauri::Result<()> {
    let at = crate::position::load(app, BUBBLE_SIZE).unwrap_or_else(|| default_bubble_position(app));
    let guard_handle = app.clone();
    let bubble = PanelBuilder::<_, BubblePanel>::new(app, BUBBLE)
        .url(WebviewUrl::App("bubble.html".into()))
        .title("SIRUS bubble")
        .size(Size::Logical(LogicalSize::new(BUBBLE_SIZE, BUBBLE_SIZE)))
        .position(Position::Logical(at))
        .level(PanelLevel::Status)
        .transparent(true)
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
    bubble.show();
    remember_bubble_moves(app);

    let (cx, cy) = chatbar_origin(app);
    let guard_handle = app.clone();
    PanelBuilder::<_, ChatBarPanel>::new(app, CHATBAR)
        .url(WebviewUrl::App("chatbar.html".into()))
        .title("SIRUS chat bar")
        .size(Size::Logical(LogicalSize::new(CHATBAR_WIDTH, CHATBAR_MIN_HEIGHT)))
        .position(Position::Logical(LogicalPosition::new(cx, cy)))
        .level(PanelLevel::Status)
        .transparent(true)
        .has_shadow(true)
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
    // Hidden until the shortcut, the bubble or the tray shows it.
    Ok(())
}

/// Centered near the top of the main display.
fn chatbar_origin(app: &AppHandle) -> (f64, f64) {
    match app.primary_monitor() {
        Ok(Some(m)) => {
            let s = m.scale_factor();
            (
                m.position().x as f64 / s + (m.size().width as f64 / s - CHATBAR_WIDTH) / 2.0,
                m.position().y as f64 / s + 220.0,
            )
        }
        _ => (440.0, 220.0),
    }
}

fn remember_bubble_moves(app: &AppHandle) {
    let Some(window) = app.get_webview_window(BUBBLE) else { return };
    let handle = app.clone();
    let scaled = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Moved(at) = event {
            let scale = scaled.scale_factor().unwrap_or(1.0);
            crate::position::save_soon(&handle, *at, scale);
        }
    });
}

/// AppKit calls must run on the main thread; these are safe to call from any thread.
pub fn toggle_chatbar(app: &AppHandle) {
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
    run_on_main(app, show_chatbar_now);
}

pub fn hide_chatbar(app: &AppHandle) {
    run_on_main(app, hide_chatbar_now);
}

fn run_on_main(app: &AppHandle, work: impl FnOnce(&AppHandle) + Send + 'static) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || work(&handle));
}

fn show_chatbar_now(app: &AppHandle) {
    let Ok(panel) = app.get_webview_panel(CHATBAR) else { return };
    panel.show_and_make_key();
    let _ = app.emit_to(CHATBAR, SHOWN_EVENT, ());
}

fn hide_chatbar_now(app: &AppHandle) {
    if let Ok(panel) = app.get_webview_panel(CHATBAR) {
        panel.hide();
        let _ = app.emit_to(CHATBAR, HIDDEN_EVENT, ());
    }
}

/// The page measures its content and asks for a matching window height.
pub fn set_chatbar_height(app: &AppHandle, height: f64) {
    let clamped = height.clamp(CHATBAR_MIN_HEIGHT, CHATBAR_MAX_HEIGHT);
    if let Some(window) = app.get_webview_window(CHATBAR) {
        let _ = window.set_size(Size::Logical(LogicalSize::new(CHATBAR_WIDTH, clamped)));
    }
}
