import CoreGraphics
import Foundation

/// Type coercion for decoded JSON that, unlike `as? Int`, refuses booleans and fractional numbers.
public enum JSONValue {
    public static func double(_ value: Any?) -> Double? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        let d = number.doubleValue
        return d.isFinite ? d : nil
    }

    public static func int(_ value: Any?) -> Int? {
        guard let d = double(value), d == d.rounded(), abs(d) < 9e15 else { return nil }
        return Int(d)
    }

    public static func bool(_ value: Any?) -> Bool? {
        guard let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() else { return nil }
        return number.boolValue
    }
}

/// Validates a params object the way the client's strict Zod schemas do: unknown keys and wrong types are errors.
public struct ParamReader {
    private let params: JSON

    public init(_ params: JSON, allowed: Set<String>) throws {
        if let extra = Set(params.keys).subtracting(allowed).sorted().first {
            throw HelperError.badParams("Unknown parameter '\(extra)'")
        }
        self.params = params
    }

    public func has(_ key: String) -> Bool { params[key] != nil }

    public func int(_ key: String, min: Int? = nil, max: Int? = nil) throws -> Int? {
        guard let raw = params[key] else { return nil }
        guard let value = JSONValue.int(raw) else { throw HelperError.badParams("'\(key)' must be an integer") }
        if let min, value < min { throw HelperError.badParams("'\(key)' must be >= \(min)") }
        if let max, value > max { throw HelperError.badParams("'\(key)' must be <= \(max)") }
        return value
    }

    public func double(_ key: String) throws -> Double? {
        guard let raw = params[key] else { return nil }
        guard let value = JSONValue.double(raw) else { throw HelperError.badParams("'\(key)' must be a number") }
        return value
    }

    public func bool(_ key: String) throws -> Bool? {
        guard let raw = params[key] else { return nil }
        guard let value = JSONValue.bool(raw) else { throw HelperError.badParams("'\(key)' must be a boolean") }
        return value
    }

    public func string(_ key: String, minLength: Int = 0, maxLength: Int = Int.max) throws -> String? {
        guard let raw = params[key] else { return nil }
        guard let value = raw as? String else { throw HelperError.badParams("'\(key)' must be a string") }
        if value.utf16.count < minLength { throw HelperError.badParams("'\(key)' is too short") }
        if value.utf16.count > maxLength { throw HelperError.badParams("'\(key)' is too long") }
        return value
    }

    public func requiredString(_ key: String, minLength: Int = 0, maxLength: Int = Int.max) throws -> String {
        guard let value = try string(key, minLength: minLength, maxLength: maxLength) else {
            throw HelperError.badParams("'\(key)' is required")
        }
        return value
    }

    /// `[x, y, width, height]` in screen points.
    public func frame(_ key: String) throws -> CGRect? {
        guard let raw = params[key] else { return nil }
        guard let arr = raw as? [Any], arr.count == 4, let nums = Optional(arr.compactMap { JSONValue.double($0) }),
            nums.count == 4, nums[2] > 0, nums[3] > 0
        else { throw HelperError.badParams("'\(key)' must be [x, y, width, height] with positive size") }
        return CGRect(x: nums[0], y: nums[1], width: nums[2], height: nums[3])
    }

    public func point(_ key: String) throws -> CGPoint? {
        guard let raw = params[key] else { return nil }
        guard let arr = raw as? [Any], arr.count == 2, let x = JSONValue.double(arr[0]),
            let y = JSONValue.double(arr[1])
        else { throw HelperError.badParams("'\(key)' must be [x, y]") }
        return CGPoint(x: x, y: y)
    }
}
