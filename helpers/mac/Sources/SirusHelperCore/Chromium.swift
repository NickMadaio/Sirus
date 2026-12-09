import AppKit
import ApplicationServices

/// Chromium and Electron build their accessibility tree only when asked. These flags ask.
public enum Chromium {
    private static let bundlePrefixes = [
        "com.google.Chrome", "com.microsoft.edgemac", "com.brave.Browser", "company.thebrowser.Browser",
        "org.chromium", "com.operasoftware", "com.vivaldi", "com.github.Electron",
    ]
    private static let frameworkMarkers = [
        "Electron Framework.framework", "Chromium Embedded Framework.framework",
        "Google Chrome Framework.framework", "Chromium Framework.framework",
    ]
    nonisolated(unsafe) private static var enabled = Set<pid_t>()

    public static func isChromiumBundleId(_ id: String?) -> Bool {
        guard let id else { return false }
        return bundlePrefixes.contains { id == $0 || id.hasPrefix($0 + ".") }
    }

    static func looksLikeChromium(_ app: NSRunningApplication) -> Bool {
        if isChromiumBundleId(app.bundleIdentifier) { return true }
        guard let frameworks = app.bundleURL?.appendingPathComponent("Contents/Frameworks") else { return false }
        return frameworkMarkers.contains {
            FileManager.default.fileExists(atPath: frameworks.appendingPathComponent($0).path)
        }
    }

    /// Returns true when this call switched accessibility on (the app then needs a moment to build its tree).
    @discardableResult
    static func enableIfNeeded(pid: pid_t) -> Bool {
        guard !enabled.contains(pid), let app = NSRunningApplication(processIdentifier: pid),
            looksLikeChromium(app)
        else { return false }
        enabled.insert(pid)
        let axApp = AXUIElementCreateApplication(pid)
        AX.set(axApp, "AXManualAccessibility", kCFBooleanTrue)
        AX.set(axApp, "AXEnhancedUserInterface", kCFBooleanTrue)
        return true
    }
}
