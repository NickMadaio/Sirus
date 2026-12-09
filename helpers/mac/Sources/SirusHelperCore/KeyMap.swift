import CoreGraphics

public struct KeyChord: Equatable {
    public let keyCode: CGKeyCode
    public let flags: CGEventFlags
}

/// Parses "cmd+shift+t", "return", "escape", "f5" into a US-ANSI virtual key code and modifier flags.
public enum KeyMap {
    static let modifiers: [String: CGEventFlags] = [
        "cmd": .maskCommand, "command": .maskCommand, "meta": .maskCommand, "super": .maskCommand,
        "shift": .maskShift, "opt": .maskAlternate, "option": .maskAlternate, "alt": .maskAlternate,
        "ctrl": .maskControl, "control": .maskControl, "fn": .maskSecondaryFn,
    ]

    static let keys: [String: CGKeyCode] = {
        var t: [String: CGKeyCode] = [
            "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12,
            "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23,
            "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29, "]": 30, "o": 31, "u": 32, "[": 33, "i": 34,
            "p": 35, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41, "\\": 42, ",": 43, "/": 44, "n": 45, "m": 46,
            ".": 47, "`": 50,
            "return": 36, "enter": 36, "tab": 48, "space": 49, "delete": 51, "backspace": 51, "escape": 53,
            "esc": 53, "forwarddelete": 117, "home": 115, "end": 119, "pageup": 116, "pagedown": 121,
            "left": 123, "right": 124, "down": 125, "up": 126,
        ]
        let fkeys: [CGKeyCode] = [122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111]
        for (i, code) in fkeys.enumerated() { t["f\(i + 1)"] = code }
        return t
    }()

    public static func parse(_ spec: String) throws -> KeyChord {
        let tokens = spec.lowercased().split(separator: "+", omittingEmptySubsequences: false)
            .map { $0.trimmingCharacters(in: .whitespaces) }
        var flags: CGEventFlags = []
        var code: CGKeyCode?
        for token in tokens {
            if let flag = modifiers[token] {
                flags.insert(flag)
            } else if let key = keys[token], code == nil {
                code = key
            } else {
                throw HelperError.badParams("Unknown or repeated key '\(token)' in '\(spec)'")
            }
        }
        guard let code else { throw HelperError.badParams("No key in '\(spec)' (only modifiers)") }
        return KeyChord(keyCode: code, flags: flags)
    }
}
