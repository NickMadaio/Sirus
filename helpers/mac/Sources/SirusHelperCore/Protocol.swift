import Foundation

public typealias JSON = [String: Any]

/// A failure that is reported to the client as `{"error":{"code","message"}}`.
public struct HelperError: Error, Equatable {
    public let code: String
    public let message: String

    public init(code: String, message: String) {
        self.code = code
        self.message = message
    }

    public static func badParams(_ message: String) -> HelperError {
        HelperError(code: "bad_params", message: message)
    }
}

public struct Request {
    public let id: Int
    public let method: String
    public let params: JSON
}

/// A line that could not become a Request. `id` is known only when the line carried a valid one.
public struct RequestFailure: Error {
    public let id: Int?
    public let error: HelperError
}

/// JSON-lines framing: parse a request line, encode a reply line. Never throws, never crashes.
public enum Wire {
    public static func parse(_ line: String) -> Result<Request, RequestFailure> {
        guard let data = line.data(using: .utf8),
            let any = try? JSONSerialization.jsonObject(with: data),
            let obj = any as? JSON
        else {
            return .failure(fail(nil, "bad_request", "Expected one JSON object per line"))
        }
        let id = JSONValue.int(obj["id"])
        guard let id else {
            return .failure(fail(nil, "bad_request", "'id' must be an integer"))
        }
        guard let method = obj["method"] as? String, !method.isEmpty else {
            return .failure(fail(id, "bad_request", "'method' must be a non-empty string"))
        }
        let rawParams = obj["params"]
        if rawParams == nil || rawParams is NSNull {
            return .success(Request(id: id, method: method, params: [:]))
        }
        guard let params = rawParams as? JSON else {
            return .failure(fail(id, "bad_params", "'params' must be an object"))
        }
        return .success(Request(id: id, method: method, params: params))
    }

    public static func encodeResult(id: Int, _ result: JSON) -> String {
        encode(["id": id, "result": result])
            ?? encodeError(id: id, HelperError(code: "encode_failed", message: "Result is not serialisable"))
    }

    public static func encodeError(id: Int?, _ error: HelperError) -> String {
        let idValue: Any = id ?? NSNull()
        let obj: JSON = ["id": idValue, "error": ["code": error.code, "message": error.message]]
        return encode(obj) ?? #"{"id":null,"error":{"code":"encode_failed","message":"unserialisable error"}}"#
    }

    /// Largest reply line allowed, in bytes (matches MAX_HELPER_LINE_BYTES in the client).
    public static let maxLineBytes = 16 * 1024 * 1024

    /// Replaces an oversized reply with a `too_large` error so the client never sees a line it must reject.
    public static func limit(_ line: String, id: Int?, maxBytes: Int = maxLineBytes) -> String {
        guard line.utf8.count > maxBytes else { return line }
        return encodeError(id: id, HelperError(code: "too_large", message: "The reply would exceed \(maxBytes) bytes"))
    }

    private static func fail(_ id: Int?, _ code: String, _ message: String) -> RequestFailure {
        RequestFailure(id: id, error: HelperError(code: code, message: message))
    }

    private static func encode(_ obj: JSON) -> String? {
        guard JSONSerialization.isValidJSONObject(obj),
            let data = try? JSONSerialization.data(withJSONObject: obj, options: [.withoutEscapingSlashes]),
            let text = String(data: data, encoding: .utf8)
        else { return nil }
        return text
    }
}
