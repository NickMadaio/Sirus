import CoreGraphics
import CoreText
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

public enum CaptureService {
    public static func capture(_ params: JSON) throws -> JSON {
        let reader = try ParamReader(params, allowed: ["window", "region", "marks"])
        let window = try reader.bool("window") ?? false
        let region = try reader.frame("region")
        let marks = try reader.bool("marks") ?? false
        let target: CGRect? = try region ?? (window ? Frontmost.windowFrame() : nil)

        let grab = try ScreenGrab.grab(region: target)
        var image = grab.image
        if marks { image = draw(try markBoxes(grab), on: image) }
        let png = try encodePNG(image)
        return ["pngBase64": png.base64EncodedString(), "width": image.width, "height": image.height]
    }

    public static func ocr(_ params: JSON) throws -> JSON {
        let reader = try ParamReader(params, allowed: ["region"])
        let grab = try ScreenGrab.grab(region: try reader.frame("region"), maxSide: 4096)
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
        return ["boxes": boxes]
    }

    /// Marks follow the latest snapshot of the frontmost app; one is taken if there is none for it yet.
    private static func markBoxes(_ grab: Grab) throws -> [MarkBox] {
        try AX.requireTrusted()
        let pid = try Frontmost.app().processIdentifier
        if ElementRegistry.shared.pid != pid { _ = try Snapshot.take(pid: pid, maxNodes: Snapshot.defaultMaxNodes) }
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
