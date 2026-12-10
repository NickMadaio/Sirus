/// Pure rules for telling SIRUS's own apps apart from the app the user is working in.
public enum OwnApps {
    /// SIRUS's bundle ids share this prefix: the desktop app and its helper.
    public static let bundlePrefix = "app.sirus."

    public struct Candidate: Equatable {
        public let pid: Int32
        public let bundleId: String?

        public init(pid: Int32, bundleId: String?) {
            self.pid = pid
            self.bundleId = bundleId
        }
    }

    public static func isOwn(_ bundleId: String?) -> Bool {
        bundleId?.hasPrefix(bundlePrefix) ?? false
    }

    /// The first app behind SIRUS: walks window owners front to back, skipping SIRUS's own
    /// processes and anything `lookup` rejects (not a regular app). Nil when there is none.
    public static func behind(
        frontPid: Int32, owners: [Int32], lookup: (Int32) -> Candidate?
    ) -> Int32? {
        var seen: Set<Int32> = [frontPid]
        for pid in owners where !seen.contains(pid) {
            seen.insert(pid)
            guard let app = lookup(pid), !isOwn(app.bundleId) else { continue }
            return app.pid
        }
        return nil
    }
}
