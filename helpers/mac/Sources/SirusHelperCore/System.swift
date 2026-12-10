import AppKit
import ApplicationServices
import CoreGraphics
import Darwin

public enum Clipboard {
    public static func get() -> JSON {
        let text: Any = NSPasteboard.general.string(forType: .string) ?? NSNull()
        return ["text": text]
    }

    public static func set(_ params: JSON) throws -> JSON {
        let reader = try ParamReader(params, allowed: ["text"])
        let text = try reader.requiredString("text", maxLength: 200_000)
        let pasteboard = NSPasteboard.general
        pasteboard.clearContents()
        return ["ok": pasteboard.setString(text, forType: .string), "length": text.utf16.count]
    }
}

public enum Permissions {
    /// Checks only, unless a flag asks: `prompt: true` (both permissions), `screen: true` (Screen
    /// Recording only) or `accessibility: true` (Accessibility only). Asking is what makes macOS
    /// show its dialog and list "SIRUS Helper" in System Settings: a bare check never does, so the
    /// user would have nothing to turn on.
    public static func run(_ params: JSON) throws -> JSON {
        let ask = try asked(params)
        let accessibility = ask.accessibility ? requestAccessibility() : AXIsProcessTrusted()
        let screen = ask.screen ? (CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess()) : CGPreflightScreenCaptureAccess()
        var out: JSON = [
            "accessibility": accessibility, "screenRecording": screen,
            "pid": Int(getpid()), "ppid": Int(getppid()),
        ]
        if let responsible = Disclaim.responsiblePid(for: getpid()) { out["responsiblePid"] = responsible }
        return out
    }

    /// Which permissions a request may raise a dialog for.
    struct Ask: Equatable {
        let accessibility: Bool
        let screen: Bool
    }

    /// The flags of a request, without touching the system (the part tests can run).
    static func asked(_ params: JSON) throws -> Ask {
        let reader = try ParamReader(params, allowed: ["prompt", "screen", "accessibility"])
        let prompt = try reader.bool("prompt") ?? false
        let accessibility = try reader.bool("accessibility") ?? false
        let screen = try reader.bool("screen") ?? false
        return Ask(accessibility: prompt || accessibility, screen: prompt || screen)
    }

    private static func requestAccessibility() -> Bool {
        let key = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
        return AXIsProcessTrustedWithOptions([key: true] as CFDictionary)
    }
}
