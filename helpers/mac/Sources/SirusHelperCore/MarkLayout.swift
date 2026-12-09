import CoreGraphics

public struct MarkBox: Equatable {
    public let n: Int
    /// Image pixels, top-left origin.
    public let rect: CGRect
}

/// Pure geometry for numbered marks drawn on a capture.
public enum MarkLayout {
    static let minSide: CGFloat = 3

    /// Maps node frames (screen points) into image pixels, clipping to the captured region.
    public static func boxes(nodes: [(n: Int, frame: CGRect)], region: CGRect, imageSize: CGSize) -> [MarkBox] {
        guard region.width > 0, region.height > 0 else { return [] }
        let sx = imageSize.width / region.width
        let sy = imageSize.height / region.height
        return nodes.compactMap { node in
            let clipped = node.frame.intersection(region)
            guard !clipped.isNull else { return nil }
            let rect = CGRect(
                x: (clipped.minX - region.minX) * sx, y: (clipped.minY - region.minY) * sy,
                width: clipped.width * sx, height: clipped.height * sy)
            return rect.width >= minSide && rect.height >= minSide ? MarkBox(n: node.n, rect: rect) : nil
        }
    }

    /// Where the number label goes: above the box's top-left corner if it fits, otherwise inside it.
    public static func labelRect(for box: CGRect, label: CGSize, bounds: CGSize) -> CGRect {
        var origin = CGPoint(x: box.minX, y: box.minY - label.height)
        if origin.y < 0 { origin.y = box.minY }
        origin.x = max(0, min(origin.x, bounds.width - label.width))
        origin.y = max(0, min(origin.y, bounds.height - label.height))
        return CGRect(origin: origin, size: label)
    }
}

/// Maps Vision's normalised boxes (bottom-left origin, 0...1) into screen points (top-left origin).
public enum OCRGeometry {
    public static func screenFrame(normalized box: CGRect, region: CGRect) -> [Double] {
        let x: Double = region.minX + box.minX * region.width
        let y: Double = region.minY + (1 - box.maxY) * region.height
        let w: Double = box.width * region.width
        let h: Double = box.height * region.height
        return [x, y, w, h].map { ($0 * 10).rounded() / 10 }
    }
}
