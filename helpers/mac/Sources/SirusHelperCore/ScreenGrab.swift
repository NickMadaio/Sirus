import ApplicationServices
import CoreGraphics
import Foundation
import ScreenCaptureKit

/// One captured image and the screen-point region it shows.
struct Grab {
    let image: CGImage
    let region: CGRect
    let pid: Int32
}

enum ScreenGrab {
    static let defaultMaxSide = 1600

    /// Captures only `pid`'s windows inside `region`, clamped to those windows: just the front one when
    /// `frontWindowOnly`, else every visible window of the app. The filter includes exactly those windows,
    /// so no other window's pixels are in the image. Returns nil when the region lies outside them. Never
    /// prompts for permission.
    static func grab(pid: Int32, region requested: CGRect?, frontWindowOnly: Bool, maxSide: Int = defaultMaxSide) throws -> Grab? {
        guard CGPreflightScreenCaptureAccess() else {
            throw HelperError(
                code: "screen_recording_denied", message: "Screen Recording permission is not granted to this process")
        }
        let content = try shareableContent()
        let scoped = WindowScope.windows(of: pid, in: content.windows.map(info))
        guard !scoped.isEmpty else {
            throw HelperError(code: "no_windows", message: "pid \(pid) has no visible windows to read")
        }
        let included = frontWindowOnly ? WindowScope.front(scoped, axFrame: axFrame(pid)).map { [$0] } ?? [] : scoped
        guard let allowed = WindowScope.union(included),
            let target = WindowScope.clamp(requested, to: allowed)
        else { return nil }
        let display = try pick(content.displays, for: target)
        guard let region = Optional(target.intersection(display.frame)), !region.isNull, region.width >= 1, region.height >= 1
        else { return nil }
        let ids = Set(included.map(\.id))
        let filter = SCContentFilter(display: display, including: content.windows.filter { ids.contains($0.windowID) })
        let config = SCStreamConfiguration()
        config.sourceRect = region.offsetBy(dx: -display.frame.origin.x, dy: -display.frame.origin.y)
        let size = outputSize(region: region.size, pixelScale: Double(filter.pointPixelScale), maxSide: maxSide)
        config.width = Int(size.width)
        config.height = Int(size.height)
        config.showsCursor = false
        return Grab(image: try capture(filter: filter, config: config), region: region, pid: pid)
    }

    private static func info(_ w: SCWindow) -> WindowInfo {
        WindowInfo(
            id: w.windowID, pid: w.owningApplication?.processID ?? -1, frame: w.frame, onScreen: w.isOnScreen)
    }

    private static func axFrame(_ pid: Int32) -> CGRect? {
        guard AXIsProcessTrusted() else { return nil }
        let app = AXUIElementCreateApplication(pid)
        let window = AX.element(app, kAXFocusedWindowAttribute) ?? AX.element(app, kAXMainWindowAttribute)
        return window.flatMap { AX.frame($0) }
    }

    /// Pixel size for a region: native resolution, shrunk so the longest side fits maxSide.
    static func outputSize(region: CGSize, pixelScale: Double, maxSide: Int) -> CGSize {
        let w = region.width * pixelScale
        let h = region.height * pixelScale
        let factor = min(1, Double(maxSide) / max(w, h, 1))
        return CGSize(width: max(1, (w * factor).rounded()), height: max(1, (h * factor).rounded()))
    }

    private static func pick(_ displays: [SCDisplay], for region: CGRect) throws -> SCDisplay {
        guard let first = displays.first else { throw HelperError(code: "no_display", message: "No display found") }
        let scored = displays.map { ($0, $0.frame.intersection(region)) }.filter { !$0.1.isNull }
        return scored.max { $0.1.width * $0.1.height < $1.1.width * $1.1.height }?.0 ?? first
    }

    private static func shareableContent() throws -> SCShareableContent {
        let done = DispatchSemaphore(value: 0)
        var found: SCShareableContent?
        var failure: Error?
        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true) { content, error in
            found = content
            failure = error
            done.signal()
        }
        if done.wait(timeout: .now() + 8) == .timedOut { throw HelperError(code: "timeout", message: "Listing windows timed out") }
        guard let found else { throw HelperError(code: "capture_failed", message: failure?.localizedDescription ?? "No content") }
        return found
    }

    private static func capture(filter: SCContentFilter, config: SCStreamConfiguration) throws -> CGImage {
        let done = DispatchSemaphore(value: 0)
        var image: CGImage?
        var failure: Error?
        SCScreenshotManager.captureImage(contentFilter: filter, configuration: config) { result, error in
            image = result
            failure = error
            done.signal()
        }
        if done.wait(timeout: .now() + 10) == .timedOut { throw HelperError(code: "timeout", message: "Capture timed out") }
        guard let image else {
            throw HelperError(code: "capture_failed", message: failure?.localizedDescription ?? "No image returned")
        }
        return image
    }
}
