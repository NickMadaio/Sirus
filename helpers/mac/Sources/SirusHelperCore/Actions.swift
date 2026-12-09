import AppKit
import ApplicationServices

public enum Actions {
    public static func run(_ params: JSON) throws -> JSON {
        let (request, pid) = try ActRequest.parseWithPid(params)
        try AX.requireTrusted()
        try ActGuard.check(expected: pid, actual: Frontmost.app().processIdentifier)
        switch request {
        case .click(let n, let at): return try click(n: n, at: at)
        case .focus(let n): return try focus(n)
        case .type(let n, let text): return try type(n: n, text: text)
        case .key(let chord):
            Events.key(chord)
            return ok()
        case .scroll(let n, let dx, let dy):
            if let n { Events.moveMouse(to: center(of: try entry(n))) }
            Events.scroll(dx: dx, dy: dy)
            return ok()
        }
    }

    private static func ok(_ message: String? = nil) -> JSON {
        var out: JSON = ["ok": true]
        if let message { out["message"] = message }
        return out
    }

    /// Looks a number up in the latest snapshot. Numbers die with the snapshot that issued them.
    private static func entry(_ n: Int) throws -> ElementRegistry.Entry {
        guard let entry = ElementRegistry.shared.entries[n] else {
            throw HelperError(code: "stale_node", message: "Node \(n) is not in the latest snapshot; take a new one")
        }
        return entry
    }

    private static func center(of entry: ElementRegistry.Entry) -> CGPoint {
        let live = AX.frame(entry.element).flatMap { $0.width > 0 && $0.height > 0 ? $0 : nil } ?? entry.frame
        return CGPoint(x: live.midX, y: live.midY)
    }

    private static func click(n: Int?, at: CGPoint?) throws -> JSON {
        if let n {
            let e = try entry(n)
            if AX.perform(e.element, kAXPressAction) { return ok("AXPress") }
            Events.click(at: center(of: e))
            return ok("click at center")
        }
        if let at {
            Events.click(at: at)
            return ok("click at point")
        }
        throw HelperError.badParams("click needs 'n' or 'at'")
    }

    @discardableResult
    private static func focus(_ n: Int) throws -> JSON {
        let e = try entry(n)
        if AX.set(e.element, kAXFocusedAttribute, kCFBooleanTrue) { return ok() }
        if AX.perform(e.element, kAXRaiseAction) { return ok("AXRaise") }
        return ["ok": false, "message": "Element refused focus"]
    }

    private static func type(n: Int?, text: String) throws -> JSON {
        guard let n else {
            Events.type(text)
            return ok("typed with keyboard events")
        }
        let e = try entry(n)
        AX.set(e.element, kAXFocusedAttribute, kCFBooleanTrue)
        // Insert at the caret first; then append through AXValue; keyboard events are the last resort.
        if AX.isSettable(e.element, kAXSelectedTextAttribute), AX.set(e.element, kAXSelectedTextAttribute, text as CFString) {
            return ok("AXSelectedText")
        }
        if AX.isSettable(e.element, kAXValueAttribute) {
            let current = AX.string(e.element, kAXValueAttribute) ?? ""
            if AX.set(e.element, kAXValueAttribute, (current + text) as CFString) { return ok("AXValue") }
        }
        usleep(60_000)
        Events.type(text)
        return ok("typed with keyboard events")
    }
}
