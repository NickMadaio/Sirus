// The quit prompt (Docs Q-04): "Unload <model>? [Unload] [Keep loaded]".
//
// TODO(Q-04): not active yet. GET /api/models reports `loaded` for each model but not
// WHO loaded it, and there is no unload endpoint. SIRUS must never unload a model it did
// not load itself (ORION may be using it). When the API gains an `ownedBySirus` flag
// (and an unload route), ask here with a native dialog and unload only on "Unload".
use tauri::AppHandle;

/// Called when the app is about to exit. Today it does nothing, on purpose.
pub fn before_exit(_app: &AppHandle) {}
