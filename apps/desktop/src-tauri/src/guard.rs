// What a SIRUS window may load. The web front end is the only page that may hold the core's
// token, so a window never leaves the app's own origin: a link or redirect to anywhere else is
// refused, and an http(s) address is handed to the default browser instead. New windows
// (`window.open`, `target=_blank`) are refused the same way.
use tauri::{
    plugin::{Builder, TauriPlugin},
    webview::{NewWindowFeatures, NewWindowResponse},
    AppHandle, Manager, Runtime, Url,
};
use tauri_plugin_shell::ShellExt;

/// The Vite dev server `pnpm app:dev` loads the UI from (see `devUrl` in tauri.conf.json).
const DEV_ORIGIN: (&str, u16) = ("localhost", 5174);

/// True for the app's own pages: `tauri://localhost` (macOS, Linux), `http(s)://tauri.localhost`
/// (Windows), `about:blank`, and, in debug builds only, the dev server.
pub fn is_app_url(url: &Url, debug: bool) -> bool {
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "about" => url.as_str() == "about:blank",
        "http" | "https" => {
            url.host_str() == Some("tauri.localhost")
                || (debug && url.host_str() == Some(DEV_ORIGIN.0) && url.port() == Some(DEV_ORIGIN.1))
        }
        _ => false,
    }
}

/// Only web addresses go to the browser; `file:`, `javascript:`, custom schemes never do.
pub fn is_external_web(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https") && url.host_str().is_some()
}

#[allow(deprecated)] // the shell plugin's `open` is the opener already in the dependency tree
fn open_in_browser<R: Runtime>(app: &AppHandle<R>, url: &Url) {
    if is_external_web(url) {
        let _ = app.shell().open(url.as_str(), None);
    }
}

/// Blocks navigation away from the app's origin, in every window (including home, which is
/// declared in tauri.conf.json), and opens external web addresses in the default browser.
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("sirus-guard")
        .on_navigation(|webview, url| {
            if is_app_url(url, cfg!(debug_assertions)) {
                return true;
            }
            open_in_browser(webview.app_handle(), url);
            false
        })
        .build()
}

/// For a window builder: never open a new window; send web addresses to the browser.
pub fn deny_new_window<R: Runtime>(
    app: AppHandle<R>,
) -> impl Fn(Url, NewWindowFeatures) -> NewWindowResponse<R> + Send + 'static {
    move |url, _features| {
        open_in_browser(&app, &url);
        NewWindowResponse::Deny
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(text: &str) -> Url {
        Url::parse(text).expect("test url")
    }

    #[test]
    fn app_pages_are_allowed() {
        for ok in [
            "tauri://localhost/index.html",
            "tauri://localhost/chatbar.html?x=1",
            "http://tauri.localhost/index.html",
            "https://tauri.localhost/",
            "about:blank",
        ] {
            assert!(is_app_url(&url(ok), false), "{ok}");
        }
    }

    #[test]
    fn everything_else_is_blocked() {
        for bad in [
            "https://example.com/",
            "http://localhost:5174/",
            "http://localhost/",
            "http://tauri.localhost.evil.com/",
            "tauri://evil/",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,hi",
            "about:srcdoc",
            "http://127.0.0.1:5174/",
        ] {
            assert!(!is_app_url(&url(bad), false), "{bad}");
        }
    }

    #[test]
    fn the_dev_server_is_allowed_only_in_debug_builds() {
        let dev = url("http://localhost:5174/index.html");
        assert!(is_app_url(&dev, true));
        assert!(!is_app_url(&dev, false));
        assert!(!is_app_url(&url("http://localhost:5175/"), true));
    }

    #[test]
    fn only_web_addresses_go_to_the_browser() {
        assert!(is_external_web(&url("https://example.com/a")));
        assert!(is_external_web(&url("http://example.com/")));
        assert!(!is_external_web(&url("file:///etc/passwd")));
        assert!(!is_external_web(&url("javascript:alert(1)")));
        assert!(!is_external_web(&url("tauri://localhost/")));
    }
}
