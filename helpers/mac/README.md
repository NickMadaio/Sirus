# SIRUS macOS helper

A small native process that gives SIRUS eyes and hands on macOS: what is on screen, what the controls
are, and clicking, typing and scrolling in them. It is written in Swift, talks to the TypeScript side
(`packages/computer`) over stdin and stdout, and does nothing until asked.

## Protocol

One JSON object per line. Request: `{"id":1,"method":"snapshot","params":{}}`. Reply:
`{"id":1,"result":{...}}` or `{"id":1,"error":{"code":"...","message":"..."}}`. A line that cannot be
understood gets an error reply with `"id":null`; the helper never exits because of bad input.

The contract (method names, params, result shapes) is the Zod schemas in
`packages/computer/src/helper-protocol.ts`. Methods: `ping`, `frontmost`, `window_title`, `snapshot`,
`permissions`, `clipboard_get`, `clipboard_set`, `act`, `open_app`, `open_url`, `ocr`, `capture`.
Params are validated strictly: unknown keys and wrong types are `bad_params` errors.

Notes on behaviour:

- `snapshot` returns a pruned accessibility tree (actionable controls plus meaningful text). Actionable
  nodes are numbered `n`; `act` uses those numbers, which are valid until the next snapshot. Values of
  secure text fields are never returned. Chromium and Electron apps are asked to expose their tree.
- `snapshot` nodes also carry `roleDescription`, `subrole` and (on actionable nodes) `text`, the trimmed
  text of their direct children. Replies hold at most 5000 nodes or OCR boxes.
- `ocr` and `capture` require `pid`. Only that app's on-screen windows are captured (a ScreenCaptureKit
  filter that includes just those windows), `region` is clamped to their union frame, and the reply echoes
  `pid`. `capture` with `window: true` takes the app's front window only. PNGs are downscaled until the base64
  fits 12,000,000 characters. A region wholly outside the windows gives no OCR boxes (and a `bad_params`
  error for `capture`).
- `act` accepts an optional `pid`; if the frontmost app is a different process the helper answers
  `app_changed` and does nothing. A number that is not in the latest snapshot gives `stale_node`.
- A reply line over 16 MiB is replaced by a `too_large` error.
- `act` clicks with `AXPress`, falling back to a synthetic click at the element's center. `type` tries the
  accessibility value first and falls back to keyboard events. `scroll` uses pixel units; a negative `dy`
  scrolls down.
- `open_url` accepts only `http`, `https` and `mailto`.
- `capture` and `ocr` use ScreenCaptureKit and Vision. Coordinates are screen points, top-left origin.
- `permissions` only checks, unless `{"prompt": true}` is passed.

## Build

```
swift build -c release
swift test
scripts/bundle.sh          # produces build/SIRUS Helper.app (ad-hoc signed)
```

Requires macOS 14 or later and a Swift 6 toolchain (the package builds in Swift 5 language mode).
`scripts/bundle.sh` reads `SIRUS_SIGN_IDENTITY` (a Developer ID Application identity; default ad-hoc),
`SIRUS_HELPER_VERSION` and `SIRUS_BUNDLE_ID`. `scripts/smoke.mjs` runs read-only methods against the
built helper (`node scripts/smoke.mjs`).

`pnpm app:build` runs `scripts/bundle.sh` and ships the result inside SIRUS.app at
`Contents/Helpers/SIRUS Helper.app`, where the core looks for it first (after `computer.helperPath`
and `SIRUS_HELPER_PATH`). Tauri re-signs it with the app, keeping its identifier `app.sirus.helper`.

## Permissions (TCC)

macOS checks Accessibility and Screen Recording against the process that is _responsible_ for the caller,
which is normally the app that launched it (a terminal, an editor), not the helper. So the helper ships as
its own app bundle (`app.sirus.helper`) and, on start, re-executes itself once with responsibility
disclaimed, so that it is its own subject and appears as "SIRUS Helper" in System Settings. Grant it
Accessibility and Screen Recording there. `permissions` reports `pid`, `ppid` and `responsiblePid`.

For development you can keep the launcher as the subject instead: set `SIRUS_HELPER_NO_DISCLAIM=1` and grant
your terminal.

SIRUS asks the helper about permissions through a short-lived helper process each time, because macOS reads
Screen Recording once per process. Settings has a "Reset and ask again" button that runs `tccutil reset`
for the helper and app bundle ids.

Grants are tied to the code signature. An ad-hoc build gets a new identity on every rebuild and loses its
grants; sign with a stable Developer ID identity for anything you keep.
