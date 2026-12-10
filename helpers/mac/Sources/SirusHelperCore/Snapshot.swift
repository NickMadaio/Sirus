import AppKit
import ApplicationServices

/// The elements behind the numbers in the latest snapshot, so `act` and marked captures can find them again.
public final class ElementRegistry {
    public struct Entry {
        public let element: AXUIElement
        public let frame: CGRect
        public let role: String
    }

    nonisolated(unsafe) public static let shared = ElementRegistry()
    public private(set) var pid: pid_t?
    public private(set) var entries: [Int: Entry] = [:]

    public func replace(pid: pid_t, entries: [Int: Entry]) {
        self.pid = pid
        self.entries = entries
    }
}

public enum Snapshot {
    static let defaultMaxNodes = 200
    static let deadlineSeconds = 5.0
    static let perElementTimeout: Float = 0.5

    public static func run(_ params: JSON) throws -> JSON {
        let reader = try ParamReader(params, allowed: ["maxNodes", "pid"])
        let maxNodes = try reader.int("maxNodes", min: 1, max: 2000) ?? defaultMaxNodes
        let requestedPid = try reader.int("pid")
        try AX.requireTrusted()
        let pid = try requestedPid.map { pid_t($0) } ?? Frontmost.target().processIdentifier
        let result = try take(pid: pid, maxNodes: maxNodes)
        return [
            "pid": Int(pid), "nodes": result.nodes.map(\.json), "nodeCount": result.nodes.count,
            "actionable": result.actionable, "visited": result.visited, "truncated": result.truncated,
            "elapsedMs": result.elapsedMs,
        ]
    }

    struct Taken {
        let nodes: [SnapshotNode]
        let actionable: Int
        let visited: Int
        let truncated: Bool
        let elapsedMs: Int
    }

    /// Walks the app's windows and menu bar, and remembers the numbered elements.
    static func take(pid: pid_t, maxNodes: Int) throws -> Taken {
        guard NSRunningApplication(processIdentifier: pid) != nil else {
            throw HelperError(code: "no_such_app", message: "No running application with pid \(pid)")
        }
        let start = Date()
        if Chromium.enableIfNeeded(pid: pid) { Thread.sleep(forTimeInterval: 0.25) }
        let axApp = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(axApp, perElementTimeout)
        var roots = (AX.copy(axApp, kAXWindowsAttribute) as? [AXUIElement]) ?? []
        if let menu = AX.element(axApp, kAXMenuBarAttribute) { roots.append(menu) }
        let limits = WalkLimits(maxNodes: maxNodes, deadline: start.addingTimeInterval(deadlineSeconds))
        let walked = TreeWalker(source: AXTreeSource(), limits: limits).walk(roots: roots)

        var entries: [Int: ElementRegistry.Entry] = [:]
        let byNumber = Dictionary(uniqueKeysWithValues: walked.nodes.compactMap { node in node.n.map { ($0, node) } })
        for (n, element) in walked.elements {
            guard let node = byNumber[n] else { continue }
            let f = node.frame
            entries[n] = .init(
                element: element, frame: CGRect(x: f[0], y: f[1], width: f[2], height: f[3]), role: node.role)
        }
        ElementRegistry.shared.replace(pid: pid, entries: entries)
        return Taken(
            nodes: walked.nodes, actionable: walked.actionable, visited: walked.visited,
            truncated: walked.truncated, elapsedMs: Int(Date().timeIntervalSince(start) * 1000))
    }
}
