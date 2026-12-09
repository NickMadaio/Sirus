import Foundation

/// Routes one validated request to its handler. Every method name here matches HELPER_METHODS in the client.
public enum Dispatcher {
    public static let methodNames = [
        "ping", "frontmost", "window_title", "snapshot", "permissions", "clipboard_get", "clipboard_set", "act",
        "open_app", "open_url", "ocr", "capture",
    ]

    public static func handle(_ request: Request) throws -> JSON {
        let params = request.params
        switch request.method {
        case "ping":
            _ = try ParamReader(params, allowed: [])
            return ["pong": true]
        case "frontmost":
            _ = try ParamReader(params, allowed: [])
            return try Frontmost.info()
        case "window_title":
            _ = try ParamReader(params, allowed: [])
            return try Frontmost.windowTitle()
        case "snapshot": return try Snapshot.run(params)
        case "permissions": return try Permissions.run(params)
        case "clipboard_get":
            _ = try ParamReader(params, allowed: [])
            return Clipboard.get()
        case "clipboard_set": return try Clipboard.set(params)
        case "act": return try Actions.run(params)
        case "open_app": return try Launch.openApp(params)
        case "open_url": return try Launch.openURL(params)
        case "ocr": return try CaptureService.ocr(params)
        case "capture": return try CaptureService.capture(params)
        default:
            throw HelperError(code: "unknown_method", message: "Unknown method: \(request.method)")
        }
    }

    /// One input line to one output line. Anything that goes wrong becomes an error reply.
    public static func respond(to line: String) -> String {
        switch Wire.parse(line) {
        case .failure(let failure):
            return Wire.encodeError(id: failure.id, failure.error)
        case .success(let request):
            do {
                return Wire.limit(Wire.encodeResult(id: request.id, try handle(request)), id: request.id)
            } catch let error as HelperError {
                return Wire.encodeError(id: request.id, error)
            } catch {
                return Wire.encodeError(id: request.id, HelperError(code: "internal", message: "\(error)"))
            }
        }
    }
}
