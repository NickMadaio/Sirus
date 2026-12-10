# SIRUS desktop app

The SIRUS small app for macOS: a **home window**, a Spotlight-style **chat bar**
opened with a global shortcut. The front end is Preact + Vite (`src/`, two entries:
`index.html`, `chatbar.html`); `src-tauri/` wraps it in a Tauri v2
shell and runs the SIRUS core server (`apps/server`) as a child process.

## Run it

Prerequisites: Node, pnpm, and Rust (`rustup`, stable).

```sh
pnpm install
pnpm -F @sirus/server build      # the shell starts apps/server/dist/bin.js
pnpm app:dev                     # tauri dev, UI served by Vite on :5174
pnpm app:build                   # release SIRUS.app (target/release/bundle/macos)
```

Without the shell (`pnpm -F @sirus/desktop dev`) the UI runs in a browser against
an in-memory mock core; add `?mock=1` to force it.

## How it fits together

- **Core server.** On start the shell runs the server and reads its single stdout
  line `{"ready":true,"port":N,"token":"..."}`. The address and token reach every
  window through the `core_info` command and `window.__SIRUS__.core`
  (`src/bridge/tauri.ts`). The server is stopped on quit.
  - Development: `node apps/server/dist/bin.js`, or set `SIRUS_SERVER_ENTRY` to
    another entry (and `SIRUS_NODE` to a Node binary).
  - Packaged: a release build runs the bundled `SIRUS Core` (a Node single
    executable, so no repo and no system Node). `pnpm app:build` first runs
    `pnpm -F @sirus/desktop build:sidecar` (esbuild bundle, then `node --build-sea`, then an
    ad hoc `codesign` on macOS) into `src-tauri/binaries/SIRUS Core-<target-triple>`
    (git-ignored), then builds the app with `src-tauri/tauri.bundle.conf.json`, which adds
    `bundle.externalBin`. That config is separate so `cargo test` and `pnpm app:dev` need no
    sidecar. The Node that becomes the executable must be an official build (nodejs.org or
    `actions/setup-node`); Homebrew's Node cannot do it. The script uses `SIRUS_SEA_NODE` if
    set, else the newest official Node unpacked under `apps/desktop/.cache/sea-node/`
    (git-ignored), else the running Node. To set one up, download the darwin-arm64 tarball
    from nodejs.org, check it against the release's `SHASUMS256.txt`, and unpack it there.
    The bundle step adds `~/.cargo/bin` to PATH when `cargo` is not already on it.
  - The same build ships the computer-use helper at `Contents/Helpers/SIRUS Helper.app`
    (`pnpm -F @sirus/desktop build:helper` runs `helpers/mac/scripts/bundle.sh`). The bundle is
    signed ad hoc with the hardened runtime. `src-tauri/Entitlements.plist` grants the JIT
    exceptions Node needs; without them SIRUS Core aborts at start.
  - To sign with a real identity, set `SIRUS_SIGN_IDENTITY` to one listed by
    `security find-identity -v -p codesigning`. The app, SIRUS Core and the helper are all
    signed with it. An "Apple Development" identity is enough on your own Mac: the signature
    stays the same across rebuilds, so macOS keeps the helper's Accessibility and Screen
    Recording grants. Builds for other people need a "Developer ID Application" identity and
    notarization.
    A self-signed code-signing certificate from Keychain Access (Certificate Assistant, "Code
    Signing") works too. Without an identity the build is ad hoc and macOS treats every rebuild
    as a different app: a switch that was on for "SIRUS Helper" stays lit but no longer counts.
    Turn it off and on, or press "Reset and ask again" in Settings, Permissions and access
    (it runs `tccutil reset` for `app.sirus.helper` and `app.sirus.desktop`).
    A release build uses `SIRUS_SERVER_ENTRY` instead only when it is set.
- **Shortcut.** Control+Option+Space toggles the chat bar. The core's `shortcut`
  setting overrides it at the next launch. If the key cannot be registered, home
  shows a message.
- **Windows.** The chat bar is a non-activating panel (it floats over
  full-screen apps and never takes over the Dock), centred at the bottom of the screen
  the mouse is on. Closing home hides it and drops
  the Dock icon; the menu-bar icon (Open SIRUS, New chat, Quit) and the
  shortcut are always a way back.

## Letting a companion app own the chat bar

Another app can take over SIRUS's chat bar by writing a claim file into SIRUS's app data
directory, in `surface-claims/<name>.json` (on macOS
`~/Library/Application Support/app.sirus.desktop/surface-claims/<name>.json`):

```json
{
  "format": "sirus-surface-claim",
  "version": 1,
  "surface": "chatbar",
  "owner": "Companion",
  "pid": 4242,
  "heartbeatAt": "2026-12-09T10:00:00.000Z"
}
```

The schema is `packages/contracts/schema/surface-claim.schema.json`. The companion rewrites
the file with a fresh `heartbeatAt` at least every 10 seconds. SIRUS polls every 5 seconds and
treats a claim as live for 30 seconds after its heartbeat. SIRUS does not check the `pid`
(the heartbeat alone proves the companion is alive). Malformed or expired files are ignored and
never deleted; the companion should remove its file on a clean exit.

While a claim is live SIRUS hides its chat bar, frees its global shortcut, opens the home window
instead of the bar (tray "New chat"), and the Settings sheet says who handles the bar. When the
claim lapses, the bar and the shortcut come back.

## Checks

```sh
cd apps/desktop/src-tauri && cargo check
pnpm -F @sirus/desktop typecheck
pnpm vitest run apps/desktop
```
