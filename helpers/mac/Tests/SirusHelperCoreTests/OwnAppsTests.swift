import XCTest

@testable import SirusHelperCore

final class OwnAppsTests: XCTestCase {
    private let apps: [Int32: OwnApps.Candidate] = [
        1: .init(pid: 1, bundleId: "app.sirus.desktop"),
        2: .init(pid: 2, bundleId: "app.sirus.helper"),
        3: .init(pid: 3, bundleId: "com.apple.Safari"),
        4: .init(pid: 4, bundleId: "com.apple.Notes"),
    ]

    private func behind(_ owners: [Int32], front: Int32 = 1) -> Int32? {
        OwnApps.behind(frontPid: front, owners: owners) { self.apps[$0] }
    }

    func testRecognisesOnlySirusBundles() {
        XCTAssertTrue(OwnApps.isOwn("app.sirus.desktop"))
        XCTAssertTrue(OwnApps.isOwn("app.sirus.helper"))
        XCTAssertFalse(OwnApps.isOwn("com.apple.Safari"))
        XCTAssertFalse(OwnApps.isOwn("app.sirusfake"))
        XCTAssertFalse(OwnApps.isOwn(nil))
    }

    func testPicksTheFirstAppBehindSirus() {
        XCTAssertEqual(behind([1, 1, 3, 4]), 3)
    }

    func testSkipsSirusHelperAndNonRegularApps() {
        XCTAssertEqual(behind([1, 2, 99, 4, 3]), 4)
    }

    func testNilWhenOnlySirusIsOnScreen() {
        XCTAssertNil(behind([1, 2]))
        XCTAssertNil(behind([]))
    }
}
