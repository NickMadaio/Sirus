import CoreGraphics
import Foundation
import ScreenCaptureKit

/// One captured image and the screen-point region it shows (after clipping to the display).
struct Grab {
    let image: CGImage
    let region: CGRect
}

enum ScreenGrab {
    static let defaultMaxSide = 1600

    /// Captures `region` (screen points, top-left origin) or the main display. Never prompts for permission.
    static func grab(region requested: CGRect?, maxSide: Int = defaultMaxSide) throws -> Grab {
        guard CGPreflightScreenCaptureAccess() else {
            throw HelperError(
                code: "screen_recording_denied", message: "Screen Recording permission is not granted to this process")
        }
        let displays = try shareableDisplays()
        let display = try pick(displays, for: requested)
        let region = (requested ?? display.frame).intersection(display.frame)
        guard !region.isNull, region.width >= 1, region.height >= 1 else {
            throw HelperError.badParams("The region is outside every display")
        }
        let filter = SCContentFilter(display: display, excludingWindows: [])
        let config = SCStreamConfiguration()
        config.sourceRect = region.offsetBy(dx: -display.frame.origin.x, dy: -display.frame.origin.y)
        let size = outputSize(region: region.size, pixelScale: Double(filter.pointPixelScale), maxSide: maxSide)
        config.width = Int(size.width)
        config.height = Int(size.height)
        config.showsCursor = false
        let image = try capture(filter: filter, config: config)
        return Grab(image: image, region: region)
    }

    /// Pixel size for a region: native resolution, shrunk so the longest side fits maxSide.
    static func outputSize(region: CGSize, pixelScale: Double, maxSide: Int) -> CGSize {
        let w = region.width * pixelScale
        let h = region.height * pixelScale
        let factor = min(1, Double(maxSide) / max(w, h, 1))
        return CGSize(width: max(1, (w * factor).rounded()), height: max(1, (h * factor).rounded()))
    }

    private static func pick(_ displays: [SCDisplay], for region: CGRect?) throws -> SCDisplay {
        guard let first = displays.first else { throw HelperError(code: "no_display", message: "No display found") }
        guard let region else {
            return displays.first { $0.displayID == CGMainDisplayID() } ?? first
        }
        let scored = displays.map { ($0, $0.frame.intersection(region)) }.filter { !$0.1.isNull }
        let best = scored.max { $0.1.width * $0.1.height < $1.1.width * $1.1.height }
        return best?.0 ?? first
    }

    private static func shareableDisplays() throws -> [SCDisplay] {
        let done = DispatchSemaphore(value: 0)
        var found: [SCDisplay] = []
        var failure: Error?
        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true) { content, error in
            found = content?.displays ?? []
            failure = error
            done.signal()
        }
        if done.wait(timeout: .now() + 8) == .timedOut { throw HelperError(code: "timeout", message: "Listing displays timed out") }
        if let failure { throw HelperError(code: "capture_failed", message: failure.localizedDescription) }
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
