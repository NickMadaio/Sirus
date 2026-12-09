// swift-tools-version:6.0
import PackageDescription

let package = Package(
    name: "sirus-helper",
    platforms: [.macOS(.v14)],
    products: [.executable(name: "sirus-helper", targets: ["sirus-helper"])],
    targets: [
        .target(name: "SirusHelperCore", path: "Sources/SirusHelperCore"),
        .executableTarget(
            name: "sirus-helper", dependencies: ["SirusHelperCore"], path: "Sources/sirus-helper"),
        .testTarget(
            name: "SirusHelperCoreTests", dependencies: ["SirusHelperCore"],
            path: "Tests/SirusHelperCoreTests"),
    ],
    // The AX and CoreGraphics C APIs lean on global state; Swift 6 strict concurrency adds noise, not safety, here.
    swiftLanguageModes: [.v5]
)
