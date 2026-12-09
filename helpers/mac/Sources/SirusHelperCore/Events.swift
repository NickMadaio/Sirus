import CoreGraphics
import Foundation

/// Synthetic input through CGEvent. Needs the Accessibility grant; callers check it first.
enum Events {
    static func click(at point: CGPoint) {
        post(.mouseMoved, point)
        usleep(20_000)
        post(.leftMouseDown, point, clickState: 1)
        usleep(30_000)
        post(.leftMouseUp, point, clickState: 1)
    }

    private static func post(_ type: CGEventType, _ point: CGPoint, clickState: Int64 = 0) {
        guard let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: .left)
        else { return }
        if clickState > 0 { event.setIntegerValueField(.mouseEventClickState, value: clickState) }
        event.post(tap: .cghidEventTap)
    }

    static func moveMouse(to point: CGPoint) { post(.mouseMoved, point) }

    static func key(_ chord: KeyChord) {
        for down in [true, false] {
            guard let event = CGEvent(keyboardEventSource: nil, virtualKey: chord.keyCode, keyDown: down) else { continue }
            event.flags = chord.flags
            event.post(tap: .cghidEventTap)
            usleep(8_000)
        }
    }

    /// Types text as Unicode, so it does not depend on the keyboard layout. Newline and tab become real keys.
    static func type(_ text: String) {
        var chunk: [UniChar] = []
        func flush() {
            guard !chunk.isEmpty else { return }
            for down in [true, false] {
                guard let event = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down) else { continue }
                event.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: chunk)
                event.post(tap: .cghidEventTap)
            }
            chunk.removeAll(keepingCapacity: true)
            usleep(4_000)
        }
        for unit in text.utf16 {
            if unit == 10 || unit == 13 {
                flush()
                key(KeyChord(keyCode: 36, flags: []))
            } else if unit == 9 {
                flush()
                key(KeyChord(keyCode: 48, flags: []))
            } else {
                chunk.append(unit)
                if chunk.count >= 16 { flush() }
            }
        }
        flush()
    }

    /// Pixel scroll. Negative dy scrolls down, matching the client's convention.
    static func scroll(dx: Int, dy: Int) {
        guard let event = CGEvent(
            scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: Int32(dy), wheel2: Int32(dx), wheel3: 0)
        else { return }
        event.post(tap: .cghidEventTap)
    }
}
