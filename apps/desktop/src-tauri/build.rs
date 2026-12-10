// Every command the web side may invoke is listed here, so a window can call it only if a
// capability grants it (see capabilities/). Add a command here and in main.rs together.
const COMMANDS: &[&str] = &[
    "core_info",
    "shortcut_error",
    "chatbar_claim",
    "toggle_chatbar",
    "open_home",
    "hide_window",
    "set_chatbar_height",
    "open_brain_folder",
    "pick_folder",
    "reveal_folder",
    "open_screen_settings",
    "open_privacy_settings",
    "notify_permission",
    "notify_request_permission",
    "notify_show",
    "app_focused",
];

fn main() {
    let manifest = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("failed to run the tauri build step");
}
