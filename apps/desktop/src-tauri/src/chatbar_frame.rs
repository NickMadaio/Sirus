// Where the chat bar sits: centred near the bottom of a screen, growing upward. All values are
// logical points with the origin at the top left, y down (how Tauri reports monitors on macOS).

/// The visual card's widest size, and the gap kept to the screen's side edges.
const CARD_MAX_WIDTH: f64 = 720.0;
const SCREEN_GUTTER: f64 = 96.0;
const CARD_MIN_WIDTH: f64 = 320.0;
/// How far the card's bottom edge floats above the visible area (above the Dock).
const CARD_LIFT: f64 = 40.0;
/// Transparent room around the card inside the window, so its CSS shadow and glow are not
/// clipped. The page uses the same numbers as body padding (styles/chatbar.css).
pub const MARGIN_SIDE: f64 = 40.0;
pub const MARGIN_BOTTOM: f64 = 56.0;
pub const MIN_HEIGHT: f64 = 110.0;
pub const MAX_HEIGHT: f64 = 720.0;

/// A rectangle in points: left, top, width, height.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Where the window's bottom edge and horizontal centre stay while its height changes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Anchor {
    pub center_x: f64,
    pub bottom: f64,
    pub window_width: f64,
}

/// The visual card's width on a screen of this width.
pub fn card_width(screen_width: f64) -> f64 {
    (screen_width - SCREEN_GUTTER).clamp(CARD_MIN_WIDTH, CARD_MAX_WIDTH)
}

/// The window is wider than the card by the margin on both sides.
pub fn window_width(screen_width: f64) -> f64 {
    card_width(screen_width) + 2.0 * MARGIN_SIDE
}

/// The anchor for a screen's visible area (the monitor minus menu bar and Dock).
pub fn anchor(visible: Rect) -> Anchor {
    Anchor {
        center_x: visible.x + visible.width / 2.0,
        // The card sits CARD_LIFT above the area; the window reaches MARGIN_BOTTOM below the card.
        bottom: visible.y + visible.height - CARD_LIFT + MARGIN_BOTTOM,
        window_width: window_width(visible.width),
    }
}

/// The window frame for a content height: the bottom edge stays put, the top moves.
pub fn frame(anchor: Anchor, height: f64) -> Rect {
    let height = height.clamp(MIN_HEIGHT, MAX_HEIGHT);
    Rect {
        x: anchor.center_x - anchor.window_width / 2.0,
        y: anchor.bottom - height,
        width: anchor.window_width,
        height,
    }
}

/// The ONE function that places the window: the frame for a monitor's visible area and a content
/// height. Showing and every later resize both go through it, so they cannot disagree.
pub fn frame_for(visible: Rect, height: f64) -> Rect {
    frame(anchor(visible), height)
}

/// The height to place the window at when it is shown: the last height the page reported, never
/// a fixed base. The page only reports on a size CHANGE, so a hidden-and-reshown bar that kept its
/// content would otherwise sit at the base height with its card overflowing the window's bottom.
pub fn show_height(last_reported: f64) -> f64 {
    last_reported.clamp(MIN_HEIGHT, MAX_HEIGHT)
}

/// A rectangle in a monitor's own physical pixels (how Tauri reports it).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PhysicalRect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// What Tauri tells us about one monitor. On macOS every number is that monitor's logical points
/// times its OWN scale factor, so each must be divided by that same scale, never another's.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MonitorSpec {
    pub bounds: PhysicalRect,
    pub work_area: PhysicalRect,
    pub scale: f64,
}

fn to_logical(rect: &PhysicalRect, scale: f64) -> Rect {
    Rect {
        x: f64::from(rect.x) / scale,
        y: f64::from(rect.y) / scale,
        width: f64::from(rect.width) / scale,
        height: f64::from(rect.height) / scale,
    }
}

/// The monitor's visible area (minus menu bar and Dock) in global logical points.
pub fn visible_logical(monitor: &MonitorSpec) -> Rect {
    to_logical(&monitor.work_area, monitor.scale)
}

/// The index of the monitor under the cursor. Tauri reports the cursor in physical pixels at the
/// PRIMARY monitor's scale, while monitors sit in one global logical space; so the cursor is
/// divided by the primary scale and tested against each monitor's own logical bounds.
pub fn pick_monitor(
    cursor: (f64, f64),
    primary_scale: f64,
    monitors: &[MonitorSpec],
) -> Option<usize> {
    let (x, y) = (cursor.0 / primary_scale, cursor.1 / primary_scale);
    monitors.iter().position(|m| {
        let b = to_logical(&m.bounds, m.scale);
        x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height
    })
}

/// Which of position and size to apply first so the bottom edge never jumps while resizing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ApplyOrder {
    PositionFirst,
    SizeFirst,
}

/// Growing: move the top up first, then extend. Shrinking: cut the size first, then move down.
pub fn apply_order(current_height: f64, next_height: f64) -> ApplyOrder {
    if next_height > current_height { ApplyOrder::PositionFirst } else { ApplyOrder::SizeFirst }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Rect = Rect { x: 0.0, y: 0.0, width: 1728.0, height: 1000.0 };

    #[test]
    fn the_card_is_720_wide_on_a_big_screen_and_leaves_a_gutter_on_a_small_one() {
        assert_eq!(card_width(1728.0), 720.0);
        assert_eq!(card_width(600.0), 504.0);
        assert_eq!(card_width(300.0), 320.0);
    }

    #[test]
    fn the_window_is_wider_than_the_card_by_a_margin_on_each_side() {
        assert_eq!(window_width(1728.0), 800.0);
    }

    #[test]
    fn the_card_floats_forty_points_above_the_visible_bottom() {
        let a = anchor(SCREEN);
        let f = frame(a, 200.0);
        let card_bottom = f.y + f.height - MARGIN_BOTTOM;
        assert_eq!(card_bottom, 1000.0 - 40.0);
        assert_eq!(a.center_x, 864.0);
        assert_eq!(f.x, 864.0 - 400.0);
    }

    #[test]
    fn the_show_frame_and_the_resize_frame_for_one_height_are_identical() {
        let shown = frame_for(SCREEN, show_height(237.0));
        let resized = frame(anchor(SCREEN), 237.0);
        assert_eq!(shown, resized);
    }

    #[test]
    fn showing_uses_the_last_reported_height_not_the_base() {
        assert_eq!(show_height(300.0), 300.0);
        assert_eq!(show_height(10.0), MIN_HEIGHT);
        assert_eq!(show_height(9999.0), MAX_HEIGHT);
    }

    #[test]
    fn the_card_bottom_is_forty_above_the_visible_bottom_at_every_height() {
        for h in [MIN_HEIGHT, 140.0, 188.0, 400.0, MAX_HEIGHT] {
            let f = frame_for(SCREEN, h);
            assert_eq!(f.y + f.height - MARGIN_BOTTOM, 1000.0 - 40.0, "height {h}");
        }
    }

    #[test]
    fn growing_keeps_the_bottom_edge_and_moves_the_top_up() {
        let a = anchor(SCREEN);
        let (short, tall) = (frame(a, 120.0), frame(a, 400.0));
        assert_eq!(short.y + short.height, tall.y + tall.height);
        assert!(tall.y < short.y);
        assert_eq!(short.x, tall.x);
    }

    #[test]
    fn heights_are_clamped() {
        let a = anchor(SCREEN);
        assert_eq!(frame(a, 5.0).height, MIN_HEIGHT);
        assert_eq!(frame(a, 5000.0).height, MAX_HEIGHT);
    }

    #[test]
    fn a_screen_with_an_offset_and_a_dock_is_followed() {
        // A second display to the right and above, whose visible area ends 620 points down.
        let second = Rect { x: 1728.0, y: -200.0, width: 1440.0, height: 820.0 };
        let f = frame(anchor(second), 150.0);
        assert_eq!(f.x + f.width / 2.0, 1728.0 + 720.0);
        assert_eq!(f.y + f.height - MARGIN_BOTTOM, 620.0 - 40.0);
    }

    /// A Retina display at the origin, a 1x display to its right and a 2x display to its left
    /// at negative x. Physical numbers follow macOS: each is its own logical point * its scale.
    fn displays() -> [MonitorSpec; 3] {
        [
            MonitorSpec {
                bounds: PhysicalRect { x: 0, y: 0, width: 3456, height: 2234 },
                work_area: PhysicalRect { x: 0, y: 76, width: 3456, height: 2000 },
                scale: 2.0,
            },
            MonitorSpec {
                bounds: PhysicalRect { x: 1728, y: 0, width: 1920, height: 1080 },
                work_area: PhysicalRect { x: 1728, y: 25, width: 1920, height: 1000 },
                scale: 1.0,
            },
            MonitorSpec {
                bounds: PhysicalRect { x: -2880, y: -100, width: 2880, height: 1800 },
                work_area: PhysicalRect { x: -2880, y: -60, width: 2880, height: 1760 },
                scale: 2.0,
            },
        ]
    }

    #[test]
    fn the_visible_area_uses_the_monitors_own_scale_and_origin() {
        let [retina, external, left] = displays();
        assert_eq!(visible_logical(&retina), Rect { x: 0.0, y: 38.0, width: 1728.0, height: 1000.0 });
        assert_eq!(visible_logical(&external), Rect { x: 1728.0, y: 25.0, width: 1920.0, height: 1000.0 });
        assert_eq!(visible_logical(&left), Rect { x: -1440.0, y: -30.0, width: 1440.0, height: 880.0 });
    }

    #[test]
    fn the_bar_on_a_monitor_to_the_left_lands_at_negative_x() {
        let [_, _, left] = displays();
        let f = frame(anchor(visible_logical(&left)), 150.0);
        assert_eq!(f.x + f.width / 2.0, -720.0);
        assert!(f.x < 0.0);
        assert_eq!(f.y + f.height - MARGIN_BOTTOM, -30.0 + 880.0 - 40.0);
    }

    #[test]
    fn the_cursor_picks_the_monitor_it_is_over_at_each_monitors_own_scale() {
        let monitors = displays();
        // The cursor is physical at the primary (2x) scale: logical (500, 400) is (1000, 800).
        assert_eq!(pick_monitor((1000.0, 800.0), 2.0, &monitors), Some(0));
        // Logical (2000, 500) is on the 1x external even though 2000 is inside the Retina's
        // 3456 physical width.
        assert_eq!(pick_monitor((4000.0, 1000.0), 2.0, &monitors), Some(1));
        // Logical (-600, 300) is on the left display.
        assert_eq!(pick_monitor((-1200.0, 600.0), 2.0, &monitors), Some(2));
        assert_eq!(pick_monitor((9999.0, 9999.0), 2.0, &monitors), None);
    }

    #[test]
    fn growing_moves_first_and_shrinking_resizes_first() {
        assert_eq!(apply_order(110.0, 300.0), ApplyOrder::PositionFirst);
        assert_eq!(apply_order(300.0, 110.0), ApplyOrder::SizeFirst);
        assert_eq!(apply_order(200.0, 200.0), ApplyOrder::SizeFirst);
    }
}
