import Foundation

/// open_url only hands http, https and mailto to the system. Everything else (file:, javascript:, custom
/// app schemes) is refused here, before NSWorkspace sees it.
public enum URLPolicy {
    static let allowedSchemes: Set<String> = ["http", "https", "mailto"]

    public static func validate(_ text: String) throws -> URL {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: trimmed), let scheme = url.scheme?.lowercased() else {
            throw HelperError(code: "bad_url", message: "Not a valid URL")
        }
        guard allowedSchemes.contains(scheme) else {
            throw HelperError(code: "url_scheme_not_allowed", message: "Only http, https and mailto URLs can be opened")
        }
        if scheme != "mailto", (url.host ?? "").isEmpty {
            throw HelperError(code: "bad_url", message: "The URL has no host")
        }
        if scheme == "mailto", url.path.isEmpty, url.query == nil {
            throw HelperError(code: "bad_url", message: "The mailto URL has no recipient")
        }
        return url
    }
}
