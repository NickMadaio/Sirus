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
}
