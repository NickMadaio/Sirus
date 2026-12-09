import XCTest

@testable import SirusHelperCore

/// A synthetic tree: element i has info[i] and kids[i].
private struct FakeTree: TreeSource {
    var infos: [Int: NodeInfo]
    var kids: [Int: [Int]] = [:]
    func info(_ e: Int) -> NodeInfo { infos[e] ?? NodeInfo(role: "AXGroup") }
    func children(_ e: Int) -> [Int] { kids[e] ?? [] }
}

private let box = CGRect(x: 0, y: 0, width: 10, height: 10)
private func node(_ role: String, title: String? = nil, value: String? = nil, frame: CGRect? = box, subrole: String? = nil) -> NodeInfo {
    NodeInfo(role: role, subrole: subrole, title: title, value: value, frame: frame)
}
private func limits(_ max: Int = 100, depth: Int = 25) -> WalkLimits {
    WalkLimits(maxNodes: max, maxDepth: depth, deadline: .distantFuture)
}

final class NodeWalkerTests: XCTestCase {
    func testPrunesToActionableAndNumbersInOrder() {
        let tree = FakeTree(
            infos: [
                0: node("AXWindow"), 1: node("AXGroup"), 2: node("AXButton", title: "OK"),
                3: node("AXStaticText", value: "Hello"), 4: node("AXTextField", value: "abc"), 5: node("AXImage"),
            ],
            kids: [0: [1, 5], 1: [2, 3, 4]])
        let r = TreeWalker(source: tree, limits: limits()).walk(roots: [0])
        XCTAssertEqual(r.nodes.map(\.role), ["AXButton", "AXStaticText", "AXTextField"])
        XCTAssertEqual(r.nodes.map(\.n), [1, nil, 2])
        XCTAssertEqual(r.nodes.map(\.depth), [2, 2, 2])
        XCTAssertEqual(r.actionable, 2)
        XCTAssertEqual(r.visited, 6)
        XCTAssertEqual(Set(r.elements.keys), [1, 2])
        XCTAssertEqual(r.elements[2], 4)
        XCTAssertFalse(r.truncated)
    }

    func testZeroSizeContainerStillDescended() {
        let tree = FakeTree(infos: [0: node("AXGroup", frame: .zero), 1: node("AXButton", title: "Go"), 2: node("AXButton", title: "Hidden", frame: CGRect(x: 0, y: 0, width: 0, height: 5))], kids: [0: [1, 2]])
        let r = TreeWalker(source: tree, limits: limits()).walk(roots: [0])
        XCTAssertEqual(r.nodes.map(\.title), ["Go"])
    }

    func testNoFrameSkipsNodeButNotChildren() {
        let tree = FakeTree(infos: [0: node("AXButton", title: "A", frame: nil), 1: node("AXButton", title: "B")], kids: [0: [1]])
        XCTAssertEqual(TreeWalker(source: tree, limits: limits()).walk(roots: [0]).nodes.map(\.title), ["B"])
    }

    func testSecureFieldValueIsDropped() {
        let tree = FakeTree(infos: [0: node("AXTextField", title: "Password", value: "hunter2", subrole: "AXSecureTextField")])
        let r = TreeWalker(source: tree, limits: limits()).walk(roots: [0])
        XCTAssertNil(r.nodes[0].value)
        XCTAssertEqual(r.nodes[0].title, "Password")
    }

    func testMaxNodesTruncates() {
        let tree = FakeTree(infos: [0: node("AXWindow"), 1: node("AXButton", title: "1"), 2: node("AXButton", title: "2"), 3: node("AXButton", title: "3")], kids: [0: [1, 2, 3]])
        let r = TreeWalker(source: tree, limits: limits(2)).walk(roots: [0])
        XCTAssertEqual(r.nodes.count, 2)
        XCTAssertTrue(r.truncated)
    }

    func testDeadlineStopsWalk() {
        let tree = FakeTree(infos: [0: node("AXButton", title: "x")])
        let past = WalkLimits(maxNodes: 10, deadline: Date(timeIntervalSince1970: 0))
        let r = TreeWalker(source: tree, limits: past).walk(roots: [0])
        XCTAssertTrue(r.nodes.isEmpty)
        XCTAssertTrue(r.truncated)
    }

    func testDepthLimit() {
        let tree = FakeTree(infos: [0: node("AXGroup"), 1: node("AXGroup"), 2: node("AXButton", title: "deep")], kids: [0: [1], 1: [2]])
        XCTAssertTrue(TreeWalker(source: tree, limits: limits(100, depth: 1)).walk(roots: [0]).nodes.isEmpty)
    }

    func testDuplicateLabelUnderParentIsSkipped() {
        let tree = FakeTree(infos: [0: node("AXButton", title: "Save"), 1: node("AXStaticText", value: "Save"), 2: node("AXStaticText", value: "Other")], kids: [0: [1, 2]])
        let r = TreeWalker(source: tree, limits: limits()).walk(roots: [0])
        XCTAssertEqual(r.nodes.map(\.role), ["AXButton", "AXStaticText"])
        XCTAssertEqual(r.nodes[1].value, "Other")
    }

    func testTextClipping() {
        XCTAssertNil(NodePolicy.clip("  \n "))
        XCTAssertEqual(NodePolicy.clip("a\nb"), "a b")
        let long = NodePolicy.clip(String(repeating: "x", count: 200))
        XCTAssertEqual(long?.count, 81)
        XCTAssertTrue(long?.hasSuffix("…") ?? false)
    }

    func testNodeJSONOmitsAbsentFields() {
        let json = SnapshotNode(role: "AXButton", frame: [1, 2, 3, 4], depth: 0, n: 1, title: "t", value: nil, description: nil).json
        XCTAssertEqual(Set(json.keys), ["role", "frame", "depth", "n", "title"])
    }
}
