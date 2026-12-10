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
    /// Checks only, unless `prompt: true` (both permissions) or `screen: true` (Screen Recording
    /// only) is passed. Asking is what makes macOS show its dialog and list "SIRUS Helper" in
    /// System Settings: a bare check never does, so the user would have nothing to turn on.
    public static func run(_ params: JSON) throws -> JSON {
        let reader = try ParamReader(params, allowed: ["prompt", "screen"])
        let prompt = try reader.bool("prompt") ?? false
        let askScreen = try reader.bool("screen") ?? false
        let accessibility: Bool
        let screen: Bool
        if askScreen && !prompt {
            accessibility = AXIsProcessTrusted()
            screen = CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess()
        } else if prompt {
            let key = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
            accessibility = AXIsProcessTrustedWithOptions([key: true] as CFDictionary)
            screen = CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess()
        } else {
            accessibility = AXIsProcessTrusted()
            screen = CGPreflightScreenCaptureAccess()
        }
        var out: JSON = [
            "accessibility": accessibility, "screenRecording": screen,
            "pid": Int(getpid()), "ppid": Int(getppid()),
        ]
        if let responsible = Disclaim.responsiblePid(for: getpid()) { out["responsiblePid"] = responsible }
        return out
    }
}
