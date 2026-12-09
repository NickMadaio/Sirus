import AppKit

public enum Launch {
    static let appFolders = [
        "/Applications", "/System/Applications", "/System/Applications/Utilities", "/Applications/Utilities",
        NSHomeDirectory() + "/Applications",
    ]

    public static func openApp(_ params: JSON) throws -> JSON {
        let reader = try ParamReader(params, allowed: ["bundleId", "name"])
        let bundleId = try reader.string("bundleId", minLength: 1)
        let name = try reader.string("name", minLength: 1)
        guard bundleId != nil || name != nil else { throw HelperError.badParams("open_app needs 'bundleId' or 'name'") }
        let url = try bundleId.flatMap(urlForBundleId) ?? name.flatMap(urlForName)
        guard let url else { throw HelperError(code: "app_not_found", message: "No matching application is installed") }
        try open(appAt: url)
        return ["ok": true, "bundleId": Bundle(url: url)?.bundleIdentifier ?? bundleId ?? ""]
    }

    public static func openURL(_ params: JSON) throws -> JSON {
        let reader = try ParamReader(params, allowed: ["url"])
        let url = try URLPolicy.validate(try reader.requiredString("url", minLength: 1, maxLength: 8192))
        return ["ok": NSWorkspace.shared.open(url)]
    }

    private static func urlForBundleId(_ id: String) -> URL? {
        NSWorkspace.shared.urlForApplication(withBundleIdentifier: id)
    }

    /// Exact (case-insensitive) match on "<name>.app" in the standard folders. Names with path parts are refused.
    static func urlForName(_ name: String) throws -> URL? {
        guard !name.contains("/"), !name.contains("..") else {
            throw HelperError.badParams("'name' must be an application name, not a path")
        }
        let wanted = (name.hasSuffix(".app") ? name : name + ".app").lowercased()
        for folder in appFolders {
            let items = (try? FileManager.default.contentsOfDirectory(atPath: folder)) ?? []
            if let hit = items.first(where: { $0.lowercased() == wanted }) {
                return URL(fileURLWithPath: folder).appendingPathComponent(hit)
            }
        }
        return nil
    }

    private static func open(appAt url: URL) throws {
        let done = DispatchSemaphore(value: 0)
        var failure: Error?
        NSWorkspace.shared.openApplication(at: url, configuration: NSWorkspace.OpenConfiguration()) { _, error in
            failure = error
            done.signal()
        }
        if done.wait(timeout: .now() + 10) == .timedOut {
            throw HelperError(code: "timeout", message: "The application did not launch in time")
        }
        if let failure { throw HelperError(code: "open_failed", message: failure.localizedDescription) }
    }
}
