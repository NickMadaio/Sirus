import CoreGraphics
import CoreText
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

public enum CaptureService {
    struct OcrParams { let pid: Int32; let window: Bool; let region: CGRect? }
    struct CaptureParams { let pid: Int32; let window: Bool; let region: CGRect?; let marks: Bool }

    static func requirePid(_ reader: ParamReader) throws -> Int32 {
        guard let pid = try reader.int("pid", min: 1, max: Int(Int32.max)) else {
            throw HelperError.badParams("'pid' is required")
        }
        return Int32(pid)
    }

    static func parseOcr(_ params: JSON) throws -> OcrParams {
        let reader = try ParamReader(params, allowed: ["pid", "window", "region"])
        return OcrParams(
            pid: try requirePid(reader), window: try reader.bool("window") ?? false, region: try reader.frame("region"))
    }

    static func parseCapture(_ params: JSON) throws -> CaptureParams {
        let reader = try ParamReader(params, allowed: ["pid", "window", "region", "marks"])
        return CaptureParams(
            pid: try requirePid(reader), window: try reader.bool("window") ?? false,
            region: try reader.frame("region"), marks: try reader.bool("marks") ?? false)
    }

    public static func capture(_ params: JSON) throws -> JSON {
        let p = try parseCapture(params)
        var maxSide: Int? = ScreenGrab.defaultMaxSide
        while let side = maxSide {
            guard let grab = try ScreenGrab.grab(pid: p.pid, region: p.region, frontWindowOnly: p.window, maxSide: side) else {
                throw HelperError.badParams("The region is outside the windows of pid \(p.pid)")
            }
            var image = grab.image
            if p.marks { image = draw(try markBoxes(grab), on: image) }
            let base64 = try encodePNG(image).base64EncodedString()
            if base64.utf8.count <= CaptureLimits.maxBase64Chars {
                return ["pid": Int(p.pid), "pngBase64": base64, "width": image.width, "height": image.height]
            }
            maxSide = CaptureLimits.nextMaxSide(side)
        }
        throw HelperError(code: "too_large", message: "The capture is too large even after downscaling")
    }

    public static func ocr(_ params: JSON) throws -> JSON {
        let p = try parseOcr(params)
        guard let grab = try ScreenGrab.grab(pid: p.pid, region: p.region, frontWindowOnly: p.window, maxSide: 4096) else {
            return ["pid": Int(p.pid), "boxes": [JSON]()]
        }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        do {
            try VNImageRequestHandler(cgImage: grab.image, options: [:]).perform([request])
        } catch {
            throw HelperError(code: "ocr_failed", message: error.localizedDescription)
        }
        let boxes: [JSON] = (request.results ?? []).compactMap { observation in
            guard let best = observation.topCandidates(1).first else { return nil }
            return [
                "text": best.string, "frame": OCRGeometry.screenFrame(normalized: observation.boundingBox, region: grab.region),
                "confidence": Double(max(0, min(1, best.confidence))),
            ]
        }
        return ["pid": Int(p.pid), "boxes": CaptureLimits.capped(boxes)]
    }

    /// Marks follow the latest snapshot of the captured app; one is taken if there is none for it yet.
    private static func markBoxes(_ grab: Grab) throws -> [MarkBox] {
        try AX.requireTrusted()
        if ElementRegistry.shared.pid != grab.pid { _ = try Snapshot.take(pid: grab.pid, maxNodes: Snapshot.defaultMaxNodes) }
        let nodes = ElementRegistry.shared.entries.map { (n: $0.key, frame: $0.value.frame) }.sorted { $0.n < $1.n }
        let size = CGSize(width: grab.image.width, height: grab.image.height)
        return MarkLayout.boxes(nodes: nodes, region: grab.region, imageSize: size)
    }

    private static func draw(_ boxes: [MarkBox], on image: CGImage) -> CGImage {
        let w = image.width
        let h = image.height
        guard let ctx = CGContext(
            data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { return image }
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
        let bounds = CGSize(width: w, height: h)
        let font = CTFontCreateWithName("Helvetica-Bold" as CFString, 12, nil)
        let red = CGColor(red: 0.9, green: 0.1, blue: 0.1, alpha: 1)
        for box in boxes {
            let flipped = CGRect(x: box.rect.minX, y: bounds.height - box.rect.maxY, width: box.rect.width, height: box.rect.height)
            ctx.setStrokeColor(red)
            ctx.setLineWidth(1.5)
            ctx.stroke(flipped)
            let attrs: [NSAttributedString.Key: Any] = [
                .font: font, .foregroundColor: CGColor(red: 1, green: 1, blue: 1, alpha: 1),
            ]
            let line = CTLineCreateWithAttributedString(NSAttributedString(string: String(box.n), attributes: attrs))
            let text = CTLineGetBoundsWithOptions(line, [])
            let label = MarkLayout.labelRect(
                for: box.rect, label: CGSize(width: text.width + 6, height: text.height + 4), bounds: bounds)
            let labelFlipped = CGRect(x: label.minX, y: bounds.height - label.maxY, width: label.width, height: label.height)
            ctx.setFillColor(red)
            ctx.fill(labelFlipped)
            ctx.textPosition = CGPoint(x: labelFlipped.minX + 3, y: labelFlipped.minY + 2 - text.minY)
            CTLineDraw(line, ctx)
        }
        return ctx.makeImage() ?? image
    }

    private static func encodePNG(_ image: CGImage) throws -> Data {
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else {
            throw HelperError(code: "encode_failed", message: "Could not create a PNG encoder")
        }
        CGImageDestinationAddImage(dest, image, nil)
        guard CGImageDestinationFinalize(dest) else {
            throw HelperError(code: "encode_failed", message: "PNG encoding failed")
        }
        return data as Data
    }
}
