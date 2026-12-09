import AppKit
import ApplicationServices

/// Thin wrappers over the AX C API. Every read returns nil on failure; nothing here prompts.
public enum AX {
    public static func copy(_ el: AXUIElement, _ attr: String) -> CFTypeRef? {
        var ref: CFTypeRef?
        guard AXUIElementCopyAttributeValue(el, attr as CFString, &ref) == .success else { return nil }
        return ref
    }

    public static func string(_ el: AXUIElement, _ attr: String) -> String? {
        let value = copy(el, attr)
        if let s = value as? String { return s.isEmpty ? nil : s }
        if let n = value as? NSNumber { return n.stringValue }
        return nil
    }

    public static func element(_ el: AXUIElement, _ attr: String) -> AXUIElement? {
        guard let ref = copy(el, attr), CFGetTypeID(ref) == AXUIElementGetTypeID() else { return nil }
        return (ref as! AXUIElement)
    }

    public static func children(_ el: AXUIElement) -> [AXUIElement] {
        (copy(el, kAXChildrenAttribute) as? [AXUIElement]) ?? []
    }

    public static func frame(_ el: AXUIElement) -> CGRect? {
        guard let p = copy(el, kAXPositionAttribute), let s = copy(el, kAXSizeAttribute),
            CFGetTypeID(p) == AXValueGetTypeID(), CFGetTypeID(s) == AXValueGetTypeID()
        else { return nil }
        var point = CGPoint.zero
        var size = CGSize.zero
        guard AXValueGetValue(p as! AXValue, .cgPoint, &point), AXValueGetValue(s as! AXValue, .cgSize, &size)
        else { return nil }
        return CGRect(origin: point, size: size)
    }

    public static func isSettable(_ el: AXUIElement, _ attr: String) -> Bool {
        var settable: DarwinBoolean = false
        return AXUIElementIsAttributeSettable(el, attr as CFString, &settable) == .success && settable.boolValue
    }

    @discardableResult
    public static func set(_ el: AXUIElement, _ attr: String, _ value: CFTypeRef) -> Bool {
        AXUIElementSetAttributeValue(el, attr as CFString, value) == .success
    }

    public static func perform(_ el: AXUIElement, _ action: String) -> Bool {
        AXUIElementPerformAction(el, action as CFString) == .success
    }

    public static func requireTrusted() throws {
        guard AXIsProcessTrusted() else {
            throw HelperError(
                code: "ax_not_trusted",
                message: "Accessibility permission is not granted to this process (or its responsible parent)")
        }
    }
}

/// The real accessibility tree, as a TreeSource.
public struct AXTreeSource: TreeSource {
    public init() {}

    public func info(_ el: AXUIElement) -> NodeInfo {
        NodeInfo(
            role: AX.string(el, kAXRoleAttribute) ?? "?", subrole: AX.string(el, kAXSubroleAttribute),
            roleDescription: AX.string(el, kAXRoleDescriptionAttribute),
            title: AX.string(el, kAXTitleAttribute), value: AX.string(el, kAXValueAttribute),
            description: AX.string(el, kAXDescriptionAttribute), frame: AX.frame(el))
    }

    public func children(_ el: AXUIElement) -> [AXUIElement] { AX.children(el) }
}
