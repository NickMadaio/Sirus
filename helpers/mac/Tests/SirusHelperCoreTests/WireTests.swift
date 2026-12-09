import XCTest

@testable import SirusHelperCore

final class WireTests: XCTestCase {
    private func parse(_ line: String) -> Result<Request, RequestFailure> { Wire.parse(line) }

    func testParsesValidRequest() throws {
        let request = try parse(#"{"id":7,"method":"ping","params":{}}"#).get()
        XCTAssertEqual(request.id, 7)
        XCTAssertEqual(request.method, "ping")
        XCTAssertTrue(request.params.isEmpty)
    }

    func testMissingParamsBecomeEmpty() throws {
        XCTAssertTrue(try parse(#"{"id":1,"method":"ping"}"#).get().params.isEmpty)
    }

    func testGarbageLineIsBadRequestWithNullId() {
        guard case .failure(let f) = parse("not json") else { return XCTFail("expected failure") }
        XCTAssertNil(f.id)
        XCTAssertEqual(f.error.code, "bad_request")
    }

    func testNonIntegerIdIsRejected() {
        for line in [#"{"id":"x","method":"ping"}"#, #"{"id":1.5,"method":"ping"}"#, #"{"id":true,"method":"ping"}"#] {
            guard case .failure(let f) = parse(line) else { return XCTFail("expected failure for \(line)") }
            XCTAssertNil(f.id)
        }
    }

    func testMissingMethodKeepsId() {
        guard case .failure(let f) = parse(#"{"id":3}"#) else { return XCTFail("expected failure") }
        XCTAssertEqual(f.id, 3)
        XCTAssertEqual(f.error.code, "bad_request")
    }

    func testNonObjectParamsRejected() {
        guard case .failure(let f) = parse(#"{"id":4,"method":"ping","params":[1]}"#) else { return XCTFail() }
        XCTAssertEqual(f.id, 4)
        XCTAssertEqual(f.error.code, "bad_params")
    }

    func testErrorLineShape() throws {
        let line = Wire.encodeError(id: nil, HelperError(code: "c", message: "m"))
        let obj = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(line.utf8)) as? JSON)
        XCTAssertTrue(obj["id"] is NSNull)
        XCTAssertEqual((obj["error"] as? JSON)?["code"] as? String, "c")
        XCTAssertFalse(line.contains("\n"))
    }

    func testResultLineIsSingleLineEvenWithNewlinesInStrings() {
        let line = Wire.encodeResult(id: 2, ["text": "a\nb"])
        XCTAssertFalse(line.contains("\n"))
        XCTAssertTrue(line.hasPrefix("{"))
    }

    func testUnserialisableResultBecomesError() {
        let line = Wire.encodeResult(id: 2, ["x": Double.nan])
        XCTAssertTrue(line.contains("encode_failed"))
    }

    func testRespondNeverCrashesOnBadInput() {
        for line in ["", "{", "[]", "null", #"{"id":1,"method":"nope"}"#, #"{"id":1,"method":"ping","params":{"x":1}}"#] {
            let reply = Dispatcher.respond(to: line)
            XCTAssertTrue(reply.contains("error"), reply)
        }
        XCTAssertTrue(Dispatcher.respond(to: #"{"id":9,"method":"ping","params":{}}"#).contains("\"pong\":true"))
    }

    func testUnknownMethodCode() {
        XCTAssertTrue(Dispatcher.respond(to: #"{"id":1,"method":"nope"}"#).contains("unknown_method"))
    }
}

final class ParamTests: XCTestCase {
    func testBooleansAreNotIntegers() {
        XCTAssertNil(JSONValue.int(true as NSNumber))
        XCTAssertNil(JSONValue.int(1.5))
        XCTAssertEqual(JSONValue.int(3), 3)
        XCTAssertEqual(JSONValue.bool(true as NSNumber), true)
    }

    func testUnknownKeyRejected() {
        XCTAssertThrowsError(try ParamReader(["a": 1], allowed: ["b"]))
    }

    func testIntRange() throws {
        let r = try ParamReader(["n": 5000], allowed: ["n"])
        XCTAssertThrowsError(try r.int("n", min: 1, max: 2000))
    }

    func testFrameValidation() throws {
        XCTAssertEqual(try ParamReader(["f": [1, 2, 3, 4]], allowed: ["f"]).frame("f"), CGRect(x: 1, y: 2, width: 3, height: 4))
        XCTAssertThrowsError(try ParamReader(["f": [1, 2, 0, 4]], allowed: ["f"]).frame("f"))
        XCTAssertThrowsError(try ParamReader(["f": [1, 2, 3]], allowed: ["f"]).frame("f"))
    }

    func testClipboardSetValidatesText() {
        XCTAssertThrowsError(try Clipboard.set([:]))
        XCTAssertThrowsError(try Clipboard.set(["text": 5]))
    }
}

final class ActRequestTests: XCTestCase {
    func testClickNeedsTarget() {
        XCTAssertThrowsError(try ActRequest.parse(["kind": "click"]))
        XCTAssertEqual(try ActRequest.parse(["kind": "click", "n": 3]), .click(n: 3, at: nil))
        XCTAssertEqual(try ActRequest.parse(["kind": "click", "at": [10, 20]]), .click(n: nil, at: CGPoint(x: 10, y: 20)))
    }

    func testStrictKeys() {
        XCTAssertThrowsError(try ActRequest.parse(["kind": "focus", "n": 1, "extra": 1]))
        XCTAssertThrowsError(try ActRequest.parse(["kind": "bogus"]))
        XCTAssertThrowsError(try ActRequest.parse([:]))
    }

    func testTypeAndScroll() throws {
        XCTAssertEqual(try ActRequest.parse(["kind": "type", "text": "hi"]), .type(n: nil, text: "hi"))
        XCTAssertEqual(try ActRequest.parse(["kind": "scroll", "dy": -120]), .scroll(n: nil, dx: 0, dy: -120))
        XCTAssertEqual(try ActRequest.parse(["kind": "scroll", "dy": -9e9]), .scroll(n: nil, dx: 0, dy: -10_000))
    }

    func testKeyParsing() throws {
        XCTAssertEqual(try KeyMap.parse("cmd+shift+T"), KeyChord(keyCode: 17, flags: [.maskCommand, .maskShift]))
        XCTAssertEqual(try KeyMap.parse("Return"), KeyChord(keyCode: 36, flags: []))
        XCTAssertEqual(try KeyMap.parse("f5").keyCode, 96)
        XCTAssertThrowsError(try KeyMap.parse("cmd+"))
        XCTAssertThrowsError(try KeyMap.parse("cmd+a+b"))
        XCTAssertThrowsError(try KeyMap.parse("shift"))
        XCTAssertThrowsError(try KeyMap.parse("hyper+a"))
    }
}

final class URLPolicyTests: XCTestCase {
    func testAllowsWebAndMail() throws {
        XCTAssertNoThrow(try URLPolicy.validate("https://example.com/a?b=1"))
        XCTAssertNoThrow(try URLPolicy.validate(" http://example.com "))
        XCTAssertNoThrow(try URLPolicy.validate("mailto:someone@example.com"))
        XCTAssertNoThrow(try URLPolicy.validate("HTTPS://Example.com"))
    }

    func testRefusesOtherSchemes() {
        for bad in ["file:///etc/passwd", "javascript:alert(1)", "ssh://host", "x-apple.systempreferences:", "tel:123", "example.com", ""] {
            XCTAssertThrowsError(try URLPolicy.validate(bad), bad)
        }
    }

    func testRefusesHostlessWebUrl() {
        XCTAssertThrowsError(try URLPolicy.validate("https://"))
        XCTAssertThrowsError(try URLPolicy.validate("mailto:"))
    }
}

final class GeometryTests: XCTestCase {
    func testMarkBoxesScaleAndClip() {
        let region = CGRect(x: 100, y: 100, width: 200, height: 100)
        let boxes = MarkLayout.boxes(
            nodes: [
                (1, CGRect(x: 110, y: 110, width: 50, height: 20)),
                (2, CGRect(x: 0, y: 0, width: 50, height: 50)),  // outside
                (3, CGRect(x: 280, y: 190, width: 100, height: 100)),  // clipped
                (4, CGRect(x: 120, y: 120, width: 1, height: 1)),  // too small
            ], region: region, imageSize: CGSize(width: 400, height: 200))
        XCTAssertEqual(boxes.map(\.n), [1, 3])
        XCTAssertEqual(boxes[0].rect, CGRect(x: 20, y: 20, width: 100, height: 40))
        XCTAssertEqual(boxes[1].rect, CGRect(x: 360, y: 180, width: 40, height: 20))
    }

    func testLabelPlacement() {
        let bounds = CGSize(width: 100, height: 100)
        let label = CGSize(width: 20, height: 10)
        XCTAssertEqual(MarkLayout.labelRect(for: CGRect(x: 10, y: 30, width: 30, height: 30), label: label, bounds: bounds).origin, CGPoint(x: 10, y: 20))
        XCTAssertEqual(MarkLayout.labelRect(for: CGRect(x: 10, y: 2, width: 30, height: 30), label: label, bounds: bounds).origin, CGPoint(x: 10, y: 2))
        XCTAssertEqual(MarkLayout.labelRect(for: CGRect(x: 95, y: 50, width: 30, height: 30), label: label, bounds: bounds).minX, 80)
    }

    func testOCRFrameFlipsY() {
        // Vision: bottom-left origin. A box at the top-left of the region ends at y = region.minY.
        let frame = OCRGeometry.screenFrame(normalized: CGRect(x: 0, y: 0.9, width: 0.5, height: 0.1), region: CGRect(x: 10, y: 20, width: 200, height: 100))
        XCTAssertEqual(frame, [10, 20, 100, 10])
    }

    func testOutputSizeCapsLongestSide() {
        let size = ScreenGrab.outputSize(region: CGSize(width: 1600, height: 900), pixelScale: 2, maxSide: 1600)
        XCTAssertEqual(size, CGSize(width: 1600, height: 900))
        XCTAssertEqual(ScreenGrab.outputSize(region: CGSize(width: 100, height: 50), pixelScale: 2, maxSide: 1600), CGSize(width: 200, height: 100))
    }
}

final class DisclaimTests: XCTestCase {
    func testRelaunchOnlyOnce() {
        XCTAssertTrue(Disclaim.shouldRelaunch(environment: [:]))
        XCTAssertFalse(Disclaim.shouldRelaunch(environment: ["SIRUS_HELPER_DISCLAIMED": "1"]))
        XCTAssertFalse(Disclaim.shouldRelaunch(environment: ["SIRUS_HELPER_NO_DISCLAIM": "1"]))
    }

    func testChromiumDetection() {
        XCTAssertTrue(Chromium.isChromiumBundleId("com.google.Chrome"))
        XCTAssertTrue(Chromium.isChromiumBundleId("com.google.Chrome.canary"))
        XCTAssertFalse(Chromium.isChromiumBundleId("com.google.Chromecast"))
        XCTAssertFalse(Chromium.isChromiumBundleId("com.apple.finder"))
        XCTAssertFalse(Chromium.isChromiumBundleId(nil))
    }
}
