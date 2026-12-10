import AppKit
import ApplicationServices

public enum Frontmost {
    public static func app() throws -> NSRunningApplication {
        guard let app = NSWorkspace.shared.frontmostApplication else {
            throw HelperError(code: "no_frontmost", message: "No frontmost application")
        }
        return app
    }

    /// The app the user means: the frontmost one, unless that is SIRUS itself (its chat bar or
    /// window takes focus when summoned), in which case the app right behind it. Acting still
    /// checks the real frontmost app (see `Actions`), so this only changes what SIRUS looks at.
    public static func target() throws -> NSRunningApplication {
        let front = try app()
        guard OwnApps.isOwn(front.bundleIdentifier) else { return front }
        let behind = OwnApps.behind(frontPid: front.processIdentifier, owners: windowOwnersFrontToBack()) { pid in
            NSRunningApplication(processIdentifier: pid).flatMap { app in
                app.activationPolicy == .regular ? OwnApps.Candidate(pid: pid, bundleId: app.bundleIdentifier) : nil
            }
        }
        return behind.flatMap { NSRunningApplication(processIdentifier: $0) } ?? front
    }

    /// Owners of on-screen, normal-layer windows, front to back (the window server's order).
    private static func windowOwnersFrontToBack() -> [Int32] {
        let options: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
        guard let list = CGWindowListCopyWindowInfo(options, kCGNullWindowID) as? [[String: Any]] else { return [] }
        return list.compactMap { window in
            guard (window[kCGWindowLayer as String] as? Int) == 0,
                (window[kCGWindowAlpha as String] as? Double ?? 1) > 0
            else { return nil }
            return (window[kCGWindowOwnerPID as String] as? Int).map { Int32($0) }
        }
    }

    public static func info() throws -> JSON {
        let app = try target()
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
        let app = try target()
        let title: Any = focusedWindow(of: app).flatMap { AX.string($0, kAXTitleAttribute) } ?? NSNull()
        return ["app": app.localizedName ?? "", "title": title]
    }

    public static func windowFrame() throws -> CGRect {
        try AX.requireTrusted()
        guard let window = focusedWindow(of: try target()), let frame = AX.frame(window),
            frame.width > 0, frame.height > 0
        else { throw HelperError(code: "no_window", message: "The frontmost app has no readable window") }
        return frame
    }
}
