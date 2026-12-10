import XCTest

@testable import SirusHelperCore

final class WindowScopeTests: XCTestCase {
    private let wins = [
        WindowInfo(id: 1, pid: 10, frame: CGRect(x: 0, y: 0, width: 100, height: 100), onScreen: true),
        WindowInfo(id: 2, pid: 10, frame: CGRect(x: 80, y: 50, width: 100, height: 100), onScreen: true),
        WindowInfo(id: 3, pid: 10, frame: CGRect(x: 900, y: 900, width: 50, height: 50), onScreen: false),
        WindowInfo(id: 4, pid: 11, frame: CGRect(x: 0, y: 0, width: 2000, height: 2000), onScreen: true),
        WindowInfo(id: 5, pid: 10, frame: CGRect(x: 5, y: 5, width: 0, height: 0), onScreen: true),
    ]

    func testOnlyOwnedOnScreenWindowsAreInScope() {
        XCTAssertEqual(WindowScope.windows(of: 10, in: wins).map(\.id), [1, 2])
        XCTAssertTrue(WindowScope.windows(of: 99, in: wins).isEmpty)
    }

    func testUnionFrame() {
        XCTAssertEqual(WindowScope.union(WindowScope.windows(of: 10, in: wins)), CGRect(x: 0, y: 0, width: 180, height: 150))
        XCTAssertNil(WindowScope.union([]))
    }

    func testClampRegion() {
        let union = CGRect(x: 0, y: 0, width: 180, height: 150)
        XCTAssertEqual(WindowScope.clamp(CGRect(x: 100, y: 100, width: 500, height: 500), to: union), CGRect(x: 100, y: 100, width: 80, height: 50))
        XCTAssertEqual(WindowScope.clamp(nil, to: union), union)
        XCTAssertNil(WindowScope.clamp(CGRect(x: 500, y: 500, width: 10, height: 10), to: union))
        XCTAssertNil(WindowScope.clamp(CGRect(x: 179.5, y: 0, width: 10, height: 10), to: union))
    }

    func testFrontWindowPrefersAXFrameMatch() {
        let own = WindowScope.windows(of: 10, in: wins)
        XCTAssertEqual(WindowScope.front(own, axFrame: CGRect(x: 80, y: 50, width: 100, height: 100))?.id, 2)
        XCTAssertEqual(WindowScope.front(own, axFrame: nil)?.id, 1)
        XCTAssertNil(WindowScope.front([], axFrame: nil))
    }

    func testBase64ShrinkSchedule() {
        XCTAssertEqual(CaptureLimits.nextMaxSide(1600), 1200)
        XCTAssertNil(CaptureLimits.nextMaxSide(300))
        XCTAssertEqual(CaptureLimits.maxBase64Chars, 12_000_000)
    }

    func testBoxCap() {
        XCTAssertEqual(CaptureLimits.capped(Array(0..<6000)).count, 5000)
    }
}

final class ReplyAndActGuardTests: XCTestCase {
    func testOversizedReplyBecomesTooLarge() {
        let big = Wire.encodeResult(id: 1, ["text": String(repeating: "x", count: 100)])
        XCTAssertEqual(Wire.limit(big, id: 1, maxBytes: 50).contains("too_large"), true)
        XCTAssertEqual(Wire.limit(big, id: 1, maxBytes: 5000), big)
    }

    func testActPidGuard() {
        XCTAssertNoThrow(try ActGuard.check(expected: nil, actual: 5))
        XCTAssertNoThrow(try ActGuard.check(expected: 5, actual: 5))
        XCTAssertThrowsError(try ActGuard.check(expected: 4, actual: 5)) {
            XCTAssertEqual(($0 as? HelperError)?.code, "app_changed")
        }
    }

    func testActParsesPidSeparately() throws {
        let (req, pid) = try ActRequest.parseWithPid(["kind": "click", "n": 2, "pid": 77])
        XCTAssertEqual(req, .click(n: 2, at: nil))
        XCTAssertEqual(pid, 77)
        XCTAssertThrowsError(try ActRequest.parseWithPid(["kind": "key", "key": "a", "pid": "x"]))
        XCTAssertThrowsError(try ActRequest.parseWithPid(["kind": "click", "pid": 3]))
    }

    func testOcrAndCaptureRequirePid() {
        XCTAssertThrowsError(try CaptureService.parseOcr([:]))
        XCTAssertThrowsError(try CaptureService.parseOcr(["region": [0, 0, 1, 1]]))
        XCTAssertEqual(try CaptureService.parseOcr(["pid": 3]).pid, 3)
        XCTAssertEqual(try CaptureService.parseOcr(["pid": 3]).window, false)
        XCTAssertEqual(try CaptureService.parseOcr(["pid": 3, "window": true]).window, true)
        XCTAssertThrowsError(try CaptureService.parseOcr(["pid": 3, "windows": true]))
        XCTAssertThrowsError(try CaptureService.parseCapture(["window": true]))
        let c = try? CaptureService.parseCapture(["pid": 3, "window": true, "marks": true, "region": [1, 2, 3, 4]])
        XCTAssertEqual(c?.pid, 3)
        XCTAssertEqual(c?.window, true)
        XCTAssertEqual(c?.marks, true)
    }
}

final class TextAndRoleTests: XCTestCase {
    private struct Tree: TreeSource {
        var infos: [Int: NodeInfo]
        var kids: [Int: [Int]]
        func info(_ e: Int) -> NodeInfo { infos[e]! }
        func children(_ e: Int) -> [Int] { kids[e] ?? [] }
    }
    private let f = CGRect(x: 0, y: 0, width: 5, height: 5)

    func testChildTextRoleDescriptionAndSubrole() {
        let tree = Tree(
            infos: [
                0: NodeInfo(role: "AXButton", subrole: "AXCloseButton", roleDescription: "close button", frame: f),
                1: NodeInfo(role: "AXStaticText", value: "Hello", frame: f),
                2: NodeInfo(role: "AXStaticText", value: "world", frame: f),
            ], kids: [0: [1, 2]])
        let r = TreeWalker(source: tree, limits: WalkLimits(maxNodes: 10, deadline: .distantFuture)).walk(roots: [0])
        XCTAssertEqual(r.nodes[0].text, "Hello world")
        XCTAssertEqual(r.nodes[0].roleDescription, "close button")
        XCTAssertEqual(r.nodes[0].subrole, "AXCloseButton")
        XCTAssertEqual(r.nodes[0].json["text"] as? String, "Hello world")
    }

    func testTextCappedAndSecureChildDropped() {
        let long = String(repeating: "a", count: 500)
        let tree = Tree(
            infos: [
                0: NodeInfo(role: "AXLink", frame: f),
                1: NodeInfo(role: "AXStaticText", value: long, frame: f),
                2: NodeInfo(role: "AXStaticText", subrole: "AXSecureTextField", value: "secret", frame: f),
            ], kids: [0: [1, 2]])
        let text = TreeWalker(source: tree, limits: WalkLimits(maxNodes: 10, deadline: .distantFuture)).walk(roots: [0]).nodes[0].text
        XCTAssertLessThanOrEqual(text?.count ?? 0, 201)
        XCTAssertFalse(text?.contains("secret") ?? true)
    }

    func testNodeCapIs5000() {
        XCTAssertEqual(WalkLimits(maxNodes: 99_999, deadline: .distantFuture).maxNodes, 5000)
    }
}
