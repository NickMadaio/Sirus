import CoreGraphics

/// A window as far as scoping cares: who owns it, where it is, whether it is on screen.
public struct WindowInfo: Equatable {
    public let id: UInt32
    public let pid: Int32
    public let frame: CGRect
    public let onScreen: Bool

    public init(id: UInt32, pid: Int32, frame: CGRect, onScreen: Bool) {
        self.id = id
        self.pid = pid
        self.frame = frame
        self.onScreen = onScreen
    }
}

/// Pure rules that keep `ocr` and `capture` inside one app's windows.
public enum WindowScope {
    /// Visible windows owned by `pid`. Nothing owned by any other process is ever returned.
    public static func windows(of pid: Int32, in all: [WindowInfo]) -> [WindowInfo] {
        all.filter { $0.pid == pid && $0.onScreen && $0.frame.width >= 1 && $0.frame.height >= 1 }
    }

    public static func union(_ windows: [WindowInfo]) -> CGRect? {
        windows.map(\.frame).reduce(nil) { acc, frame in acc.map { $0.union(frame) } ?? frame }
    }

    /// Clamps a requested region to the allowed area. Nil when nothing of it is inside (or under one point).
    public static func clamp(_ region: CGRect?, to allowed: CGRect) -> CGRect? {
        let clamped = (region ?? allowed).intersection(allowed)
        guard !clamped.isNull, clamped.width >= 1, clamped.height >= 1 else { return nil }
        return clamped
    }

    /// The window to treat as frontmost: the one matching the app's focused AX window, else the first listed.
    public static func front(_ windows: [WindowInfo], axFrame: CGRect?) -> WindowInfo? {
        if let axFrame, let match = windows.min(by: { distance($0.frame, axFrame) < distance($1.frame, axFrame) }),
            distance(match.frame, axFrame) < 8
        {
            return match
        }
        return windows.first
    }

    private static func distance(_ a: CGRect, _ b: CGRect) -> CGFloat {
        abs(a.minX - b.minX) + abs(a.minY - b.minY) + abs(a.width - b.width) + abs(a.height - b.height)
    }
}

public enum CaptureLimits {
    /// Mirrors MAX_PNG_BASE64_CHARS and MAX_REPLY_ITEMS in the client.
    public static let maxBase64Chars = 12_000_000
    public static let maxItems = 5000

    /// The next, smaller longest-side to try after a PNG came out too big; nil when it is already tiny.
    public static func nextMaxSide(_ current: Int) -> Int? {
        let next = current * 3 / 4
        return next >= 320 ? next : nil
    }

    public static func capped<T>(_ items: [T]) -> [T] { Array(items.prefix(maxItems)) }
}
