# Contributing to SIRUS

Thanks for helping. SIRUS is early, so please open an issue before starting
anything large.

## Setup

Requirements: Node 22+, pnpm, and for the desktop app Rust and the Xcode
Command Line Tools (macOS 14+).

```bash
pnpm install
pnpm build
```

`pnpm app:dev` runs the desktop app; the CLI is `node apps/cli/dist/bin.js`.

## How we work

- **Test first.** Write the failing test, make it pass, then refactor. Tests are
  co-located as `*.test.ts`. Coverage must stay at or above 80% (enforced in
  `vitest.config.ts`).
- **Small files and functions.** 200-400 lines typical, 800 max; functions under
  50 lines; no deep nesting.
- **Immutable data.** Return new objects instead of mutating.
- **Validate external input with Zod** and handle errors with context.
- **No `console.log`** in product code; a CLI writes with `process.stdout.write`.
- **Nothing user-specific** (names, paths, machines, keys) may be hard-coded.
- Imports use `.js` extensions (NodeNext).

## Run the gate before you push

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test:coverage
pnpm build
```

CI runs the same checks on macOS and Linux, plus a secret scan.

## Commits

Conventional commits: `<type>: <description>`, with type one of `feat`, `fix`,
`refactor`, `docs`, `test`, `chore`, `perf`, `ci`.

## Pull requests

Keep each PR a coherent batch: one feature or one layer slice. Fill in
[the pull request template](.github/pull_request_template.md): summary, design
walkthrough, key files in reading order, how it was tested and follow-ups.
Nothing merges without the maintainer's approval.

## Conduct and security

See the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities privately,
as described in [SECURITY.md](SECURITY.md), not in public issues.
