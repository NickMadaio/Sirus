// Guards the split between what every SIRUS window may do and what only home may. The chat bar
// loads the same web app, so anything sensitive must be granted to home alone.

#[cfg(test)]
mod tests {
    use serde_json::Value;

    const SHARED: &str = include_str!("../capabilities/default.json");
    const HOME: &str = include_str!("../capabilities/home.json");
    const HOME_ONLY: [&str; 7] = [
        "allow-open-brain-folder",
        "allow-reveal-folder",
        "allow-open-screen-settings",
        "allow-notify-permission",
        "allow-notify-request-permission",
        "allow-notify-show",
        "allow-app-focused",
    ];

    fn parse(text: &str) -> Value {
        serde_json::from_str(text).expect("capability files are JSON")
    }

    fn list(value: &Value, key: &str) -> Vec<String> {
        value[key]
            .as_array()
            .expect("an array")
            .iter()
            .filter_map(|v| v.as_str().map(str::to_owned))
            .collect()
    }

    #[test]
    fn the_sensitive_commands_are_granted_to_home_alone() {
        let (shared, home) = (parse(SHARED), parse(HOME));
        assert_eq!(list(&home, "windows"), ["home"]);
        for permission in HOME_ONLY {
            assert!(list(&home, "permissions").iter().any(|p| p == permission), "{permission}");
            assert!(!list(&shared, "permissions").iter().any(|p| p == permission), "{permission}");
        }
    }

    #[test]
    fn the_shared_set_still_reaches_every_window() {
        let windows = list(&parse(SHARED), "windows");
        for label in ["home", "chatbar"] {
            assert!(windows.iter().any(|w| w == label), "{label}");
        }
    }
}
