# SIRUS

**Give your local models real tools.**

SIRUS is an open-source, model-agnostic agent harness for local LLMs (Ollama
first). It turns a model running on your own machine into an assistant that can
research the web, help with code, operate your Mac, remember things and use
skills, with permissions enforced in code rather than in prompts. It ships as a
macOS desktop app (Tauri + Preact, with a Swift helper for computer use) and a
command-line tool, built as a TypeScript pnpm monorepo.

> **Status: early / alpha.** Expect rough edges and breaking changes. There is
> no packaged download yet; you build it from source.

<!-- screenshots -->

## Features

- **Chat and research.** Cited answers from web search (a keyless chain, so it
  works with no account), full-page reading and discussion threads, using
  SIRUS's own sandboxed browser.
- **Coding tools confined to project folders.** Read and edit files, run tests
  and commands, with every edit undoable and risky commands blocked.
- **Computer use on macOS.** Operate desktop apps through the accessibility tree
  first and screenshots only when needed, with a per-app grant for each app.
- **Skills.** Add your own as folders containing a `SKILL.md`.
- **Memory (the "brain").** A plain Markdown notes folder (Obsidian-style) that
  SIRUS finds or creates on first run, writes to carefully and searches.
- **Permission modes.** Ask every time, Ask for changes, Auto-accept edits, Plan
  only, or Don't ask.
- **MCP server.** Drive SIRUS from another assistant (`sirus-mcp`).
- **Any model.** A capability probe runs per model and SIRUS adapts (native
  tool calls, schema-constrained JSON, or a forgiving text format with repair).
  Ollama first, plus OpenAI-compatible local servers (llama-server, LM Studio).
- **A good neighbour.** SIRUS never evicts or reloads a model another app
  loaded.

## Requirements

- macOS 14 (Sonoma) or later for the desktop app and computer use (the Swift
  helper targets macOS 14). The CLI is plain Node.
- [Node.js](https://nodejs.org) 22 or later and [pnpm](https://pnpm.io).
- [Rust](https://rustup.rs) (stable) for the desktop app.
- Xcode Command Line Tools (`xcode-select --install`) for the Swift helper.
- [Ollama](https://ollama.com) with at least one model pulled.

## Install and build from source

```bash
git clone https://github.com/NickMadaio/Sirus.git
cd Sirus
pnpm install
pnpm build
pnpm app:build
```

`pnpm app:build` builds the core server as a single-file sidecar, builds the
Swift helper and bundles the app. It lands at:

```
apps/desktop/src-tauri/target/release/bundle/macos/SIRUS.app
```

For development, `pnpm app:dev` runs the app with hot reload. Details are in
[`apps/desktop/README.md`](apps/desktop/README.md).

CLI without the app:

```bash
node apps/cli/dist/bin.js models
node apps/cli/dist/bin.js chat "What is 17*23? Use the calculator." --demo-tools
```

## First run

Open SIRUS. A setup flow walks through Models, Brain, Search, Accounts and
Permissions. It detects your model runtime; if Ollama is installed but has no
models, it suggests a starter set sized to your RAM and shows the
`ollama pull ...` commands (SIRUS does not download models for you). From the
terminal, `sirus setup` does the same job.

### macOS notes

- The app is **ad-hoc signed**, not notarized. On first launch macOS may block
  it: right-click `SIRUS.app` and choose **Open**.
- Accessibility and Screen Recording grants (needed for computer use) are tied
  to the app's signature, so they **reset after each rebuild**. Grant them again
  in System Settings > Privacy & Security. Set `SIRUS_SIGN_IDENTITY` before
  bundling to sign with your own identity and keep them.

## Privacy

SIRUS is local-first: models, sessions, memory and settings stay on your
machine, and there is no SIRUS cloud service. What can touch the network:

- **Web search.** Providers are tried in a chain. The default keyless path
  includes Tavily's keyless mode, which sends your search query to Tavily's
  servers. You can turn it off or add your own key in Settings.
- **Browsing and page reading.** Pages you ask SIRUS to read are fetched by its
  own browser.
- **Optional integrations** you configure yourself (for example search API keys
  or social sources).

Web and file content is treated as data, never as instructions.

## Development

```bash
pnpm test              # unit tests
pnpm test:coverage     # 80% minimum, enforced in vitest.config.ts
pnpm lint
pnpm typecheck
pnpm format            # prettier
```

Layout: `packages/*` are libraries (`contracts`, `provider`, `models`, `loop`,
`policy`, `tools`, `web`, `memory`, `computer`, `runtime`, and more) and
`apps/*` are the surfaces (`cli`, `server`, `mcp-server`, `desktop`), with the
Swift helper in `helpers/`. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Contributing and security

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). To report a vulnerability, see
[SECURITY.md](SECURITY.md).

## License

The license is being finalized. Until it is published, no license is granted.
