# SIRUS desktop app

The SIRUS small app for macOS: a **home window**, a Spotlight-style **chat bar**
opened with a global shortcut, and a small floating **bubble** that shows what
SIRUS is doing. The front end is Preact + Vite (`src/`, three entries:
`index.html`, `chatbar.html`, `bubble.html`); `src-tauri/` wraps it in a Tauri v2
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
    A release build uses `SIRUS_SERVER_ENTRY` instead only when it is set.
- **Shortcut.** Control+Option+Space toggles the chat bar. The core's `shortcut`
  setting overrides it at the next launch. If the key cannot be registered, home
  shows a message.
- **Windows.** The bubble and chat bar are non-activating panels (they float over
  full-screen apps and never take over the Dock). Closing home hides it and drops
  the Dock icon; the menu-bar icon (Open SIRUS, New chat, Quit) and the bubble
  are always a way back. The bubble remembers where you left it.

## Checks

```sh
cd apps/desktop/src-tauri && cargo check
pnpm -F @sirus/desktop typecheck
pnpm vitest run apps/desktop
```
