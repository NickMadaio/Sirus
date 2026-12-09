import CoreGraphics

/// A validated `act` request. Parsing is pure so it can be tested without touching the system.
public enum ActRequest: Equatable {
    case click(n: Int?, at: CGPoint?)
    case focus(n: Int)
    case type(n: Int?, text: String)
    case key(KeyChord)
    case scroll(n: Int?, dx: Int, dy: Int)

    /// `pid` is an optional guard on any act: the app the model believes it is acting on.
    public static func parseWithPid(_ params: JSON) throws -> (ActRequest, pid: Int?) {
        var rest = params
        var pid: Int?
        if let raw = rest.removeValue(forKey: "pid") {
            guard let value = JSONValue.int(raw) else { throw HelperError.badParams("'pid' must be an integer") }
            pid = value
        }
        return (try parse(rest), pid)
    }

    public static func parse(_ params: JSON) throws -> ActRequest {
        guard let kind = params["kind"] as? String else { throw HelperError.badParams("'kind' is required") }
        switch kind {
        case "click":
            let r = try ParamReader(params, allowed: ["kind", "n", "at"])
            let n = try r.int("n", min: 1)
            let at = try r.point("at")
            guard n != nil || at != nil else { throw HelperError.badParams("click needs 'n' or 'at'") }
            return .click(n: n, at: at)
        case "focus":
            let r = try ParamReader(params, allowed: ["kind", "n"])
            guard let n = try r.int("n", min: 1) else { throw HelperError.badParams("focus needs 'n'") }
            return .focus(n: n)
        case "type":
            let r = try ParamReader(params, allowed: ["kind", "n", "text"])
            return .type(n: try r.int("n", min: 1), text: try r.requiredString("text", maxLength: 20_000))
        case "key":
            let r = try ParamReader(params, allowed: ["kind", "key"])
            return .key(try KeyMap.parse(try r.requiredString("key", minLength: 1, maxLength: 64)))
        case "scroll":
            let r = try ParamReader(params, allowed: ["kind", "n", "dx", "dy"])
            let dx = try r.double("dx") ?? 0
            let dy = try r.double("dy") ?? 0
            return .scroll(n: try r.int("n", min: 1), dx: clampWheel(dx), dy: clampWheel(dy))
        default:
            throw HelperError.badParams("Unknown act kind '\(kind)'")
        }
    }

    static func clampWheel(_ v: Double) -> Int { Int(max(-10_000, min(10_000, v)).rounded()) }
}

public enum ActGuard {
    /// Refuses to act when the frontmost app is no longer the one the caller meant.
    public static func check(expected: Int?, actual: Int32) throws {
        guard let expected, expected != Int(actual) else { return }
        throw HelperError(
            code: "app_changed", message: "The frontmost app is pid \(actual), not pid \(expected); nothing was done")
    }
}
