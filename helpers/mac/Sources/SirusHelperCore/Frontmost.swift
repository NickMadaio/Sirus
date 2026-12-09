import AppKit
import ApplicationServices

public enum Frontmost {
    public static func app() throws -> NSRunningApplication {
        guard let app = NSWorkspace.shared.frontmostApplication else {
            throw HelperError(code: "no_frontmost", message: "No frontmost application")
        }
        return app
    }

    public static func info() throws -> JSON {
        let app = try app()
        return [
            "name": app.localizedName ?? "", "bundleId": app.bundleIdentifier ?? "",
            "pid": Int(app.processIdentifier),
        ]
    }

    public static func focusedWindow(of app: NSRunningApplication) -> AXUIElement? {
        let axApp = AXUIElementCreateApplication(app.processIdentifier)
        return AX.element(axApp, kAXFocusedWindowAttribute) ?? AX.element(axApp, kAXMainWindowAttribute)
    }

    public static func windowTitle() throws -> JSON {
        try AX.requireTrusted()
        let app = try app()
        let title: Any = focusedWindow(of: app).flatMap { AX.string($0, kAXTitleAttribute) } ?? NSNull()
        return ["app": app.localizedName ?? "", "title": title]
    }

    public static func windowFrame() throws -> CGRect {
        try AX.requireTrusted()
        guard let window = focusedWindow(of: try app()), let frame = AX.frame(window),
            frame.width > 0, frame.height > 0
        else { throw HelperError(code: "no_window", message: "The frontmost app has no readable window") }
        return frame
    }
}
