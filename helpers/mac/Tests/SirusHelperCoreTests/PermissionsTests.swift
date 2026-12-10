import XCTest

@testable import SirusHelperCore

final class PermissionsTests: XCTestCase {
    func testABareCallAsksForNothing() throws {
        XCTAssertEqual(try Permissions.asked([:]), Permissions.Ask(accessibility: false, screen: false))
    }

    func testPromptAsksForBoth() throws {
        XCTAssertEqual(try Permissions.asked(["prompt": true]), Permissions.Ask(accessibility: true, screen: true))
    }

    func testEachFlagAsksForOnlyItsOwnPermission() throws {
        XCTAssertEqual(
            try Permissions.asked(["accessibility": true]), Permissions.Ask(accessibility: true, screen: false))
        XCTAssertEqual(
            try Permissions.asked(["screen": true]), Permissions.Ask(accessibility: false, screen: true))
        XCTAssertEqual(
            try Permissions.asked(["accessibility": false, "screen": false]),
            Permissions.Ask(accessibility: false, screen: false))
    }

    func testUnknownAndMistypedParamsAreRefused() {
        XCTAssertThrowsError(try Permissions.asked(["automation": true]))
        XCTAssertThrowsError(try Permissions.asked(["accessibility": "yes"]))
    }

    func testACheckOnlyCallAnswersWithoutPrompting() throws {
        let out = try Permissions.run([:])
        XCTAssertNotNil(out["accessibility"] as? Bool)
        XCTAssertNotNil(out["screenRecording"] as? Bool)
    }
}
