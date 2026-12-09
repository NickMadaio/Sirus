import CoreGraphics
import Foundation

/// What the walker needs to know about one element of an accessibility tree.
public struct NodeInfo {
    public var role: String
    public var subrole: String?
    public var roleDescription: String?
    public var title: String?
    public var value: String?
    public var description: String?
    public var frame: CGRect?

    public init(
        role: String, subrole: String? = nil, roleDescription: String? = nil, title: String? = nil,
        value: String? = nil, description: String? = nil, frame: CGRect? = nil
    ) {
        self.role = role
        self.subrole = subrole
        self.roleDescription = roleDescription
        self.title = title
        self.value = value
        self.description = description
        self.frame = frame
    }
}

/// A tree the walker can traverse. The real one is AX; tests use a synthetic one.
public protocol TreeSource {
    associatedtype Element
    func info(_ element: Element) -> NodeInfo
    func children(_ element: Element) -> [Element]
}

public struct SnapshotNode: Equatable {
    public let role: String
    public let frame: [Int]
    public let depth: Int
    public let n: Int?
    public let title: String?
    public let value: String?
    public let description: String?
    public var roleDescription: String? = nil
    public var subrole: String? = nil
    public var text: String? = nil

    public var json: JSON {
        var out: JSON = ["role": role, "frame": frame, "depth": depth]
        if let n { out["n"] = n }
        if let title { out["title"] = title }
        if let value { out["value"] = value }
        if let description { out["description"] = description }
        if let roleDescription { out["roleDescription"] = roleDescription }
        if let subrole { out["subrole"] = subrole }
        if let text { out["text"] = text }
        return out
    }
}

public struct WalkLimits {
    public static let nodeCap = 5000
    public var maxNodes: Int
    public var maxDepth: Int
    public var deadline: Date

    public init(maxNodes: Int, maxDepth: Int = 25, deadline: Date) {
        self.maxNodes = min(maxNodes, WalkLimits.nodeCap)
        self.maxDepth = maxDepth
        self.deadline = deadline
    }
}

public struct WalkResult<Element> {
    public let nodes: [SnapshotNode]
    /// Actionable node number -> the element behind it (for `act`).
    public let elements: [Int: Element]
    public let visited: Int
    public let truncated: Bool
    public var actionable: Int { elements.count }
}

public enum NodePolicy {
    public static let actionableRoles: Set<String> = [
        "AXButton", "AXCheckBox", "AXRadioButton", "AXTextField", "AXTextArea", "AXComboBox",
        "AXPopUpButton", "AXMenuButton", "AXMenuItem", "AXMenuBarItem", "AXLink", "AXSlider",
        "AXTabGroup", "AXTab", "AXDisclosureTriangle", "AXIncrementor", "AXSearchField", "AXSwitch",
    ]

    public static let maxTextLength = 80
    public static let maxChildTextLength = 200

    /// One line, trimmed, capped. Nil for empty text.
    public static func clip(_ text: String?) -> String? {
        guard let text else { return nil }
        let line = text.split(whereSeparator: \.isNewline).joined(separator: " ")
            .trimmingCharacters(in: .whitespaces)
        if line.isEmpty { return nil }
        return line.count > maxTextLength ? String(line.prefix(maxTextLength)) + "…" : line
    }

    public static func isSecure(_ info: NodeInfo) -> Bool {
        info.subrole == "AXSecureTextField" || info.role == "AXSecureTextField"
    }
}

/// Depth-first walk that prunes to actionable controls and meaningful static text, numbers the actionable ones,
/// and stops at maxNodes, maxDepth or the deadline.
public final class TreeWalker<Source: TreeSource> {
    private let source: Source
    private let limits: WalkLimits
    private let now: () -> Date
    private var nodes: [SnapshotNode] = []
    private var elements: [Int: Source.Element] = [:]
    private var visited = 0
    private var nextNumber = 1
    private var truncated = false

    public init(source: Source, limits: WalkLimits, now: @escaping () -> Date = Date.init) {
        self.source = source
        self.limits = limits
        self.now = now
    }

    public func walk(roots: [Source.Element]) -> WalkResult<Source.Element> {
        for root in roots { visit(root, depth: 0, parentText: nil) }
        return WalkResult(nodes: nodes, elements: elements, visited: visited, truncated: truncated)
    }

    private func visit(_ element: Source.Element, depth: Int, parentText: String?) {
        if nodes.count >= limits.maxNodes || now() > limits.deadline {
            truncated = true
            return
        }
        if depth > limits.maxDepth { return }
        visited += 1
        let info = source.info(element)
        let kids = source.children(element)
        var childText = parentText
        // Zero-size containers can still hold visible children, so only the node itself is skipped.
        if let frame = info.frame, frame.width > 0, frame.height > 0, frame.origin.x.isFinite, frame.origin.y.isFinite {
            childText = record(element, info, kids, frame, depth, parentText) ?? parentText
        }
        for child in kids { visit(child, depth: depth + 1, parentText: childText) }
    }

    /// Returns the node's own text when it was kept, so descendants can skip duplicate labels.
    private func record(
        _ element: Source.Element, _ info: NodeInfo, _ kids: [Source.Element], _ frame: CGRect, _ depth: Int, _ parentText: String?
    ) -> String? {
        let secure = NodePolicy.isSecure(info)
        let title = NodePolicy.clip(info.title)
        let value = secure ? nil : NodePolicy.clip(info.value)
        let description = NodePolicy.clip(info.description)
        let actionable = NodePolicy.actionableRoles.contains(info.role)
        let isText = info.role == "AXStaticText" && (title != nil || value != nil || description != nil)
        guard actionable || isText else { return nil }
        if isText, let text = value ?? title, text == parentText { return nil }

        var number: Int?
        if actionable {
            number = nextNumber
            elements[nextNumber] = element
            nextNumber += 1
        }
        nodes.append(
            SnapshotNode(
                role: info.role, frame: Self.rounded(frame), depth: depth, n: number, title: title,
                value: value, description: description, roleDescription: NodePolicy.clip(info.roleDescription),
                subrole: info.subrole, text: actionable ? childText(kids, title: title) : nil))
        return title ?? value
    }

    /// Text of the direct children (labels inside a button or link), without secure values or a repeat of the title.
    private func childText(_ kids: [Source.Element], title: String?) -> String? {
        let parts = kids.prefix(20).compactMap { kid -> String? in
            let info = source.info(kid)
            if NodePolicy.isSecure(info) { return NodePolicy.clip(info.title) }
            return NodePolicy.clip(info.value ?? info.title ?? info.description)
        }
        guard !parts.isEmpty else { return nil }
        var joined = parts.joined(separator: " ").trimmingCharacters(in: .whitespaces)
        if joined.count > NodePolicy.maxChildTextLength { joined = String(joined.prefix(NodePolicy.maxChildTextLength)) + "…" }
        return joined.isEmpty || joined == title ? nil : joined
    }

    static func rounded(_ f: CGRect) -> [Int] {
        [f.origin.x, f.origin.y, f.width, f.height].map { Int(max(-1e9, min(1e9, $0)).rounded()) }
    }
}
