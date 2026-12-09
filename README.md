# SIRUS

**Give your local models real tools.**

SIRUS is a model-agnostic agent harness, in early development. Point it at any
model you run locally, and it gives that model the abilities of a modern AI
agent:

- **Research.** Web search, full-page reading and discussion threads (Hacker
  News, Reddit, YouTube; X opt-in), with cited answers.
- **Coding help.** Read and edit code, run tests and commands behind a
  permission layer, and put a snippet straight onto your clipboard.
- **Files and documents.** Text, PDFs and Word files, read within the model's
  context budget.
- **Memory.** A plain Markdown notes folder (Obsidian-style) that SIRUS finds or
  creates on first run, writes to carefully, and searches.
- **Computer use** (planned). Desktop apps through the accessibility tree
  first, with screenshots only when needed, and per-app permission.

## Why

Local models are good enough to be useful, but most tools give them only a
chat box. Each model also handles tool calls differently, and some barely
handle them at all. SIRUS probes every model you install and saves what it can
do, then adapts: native tool calls, schema-constrained JSON, or a forgiving
text format with repair. The same tools work whichever model you plug in.

## Highlights

- **Any model.** A capability probe runs per model; nothing is hard-coded to a
  model name. Ollama first, plus OpenAI-compatible local servers (llama-server,
  LM Studio).
- **A good neighbour.** SIRUS never evicts, reloads or shortens the life of a
  model another app loaded, and asks before loading a slow one.
- **Safe by design.** Permissions are enforced in code, not in prompts. Risky
  commands are blocked, approval cards are short, partial approvals work ("no,
  only these two"), web and file content is treated as data, and every edit can
  be undone.
- **Every screen is a renderer.** A turn is a stream of typed events; the CLI,
  the desktop app and other apps draw the same stream, and any saved turn can be
  replayed.
- **MCP native.** Drive SIRUS from another assistant as an MCP server.
- **Local only.** No cloud service of its own.

## Status

Early development; not packaged yet. What runs today, from source:

- `sirus` CLI: `chat` (skills: chat, code, research), `models`, `probe`,
  `sessions`, `trace`, `undo`.
- A desktop app (Tauri, macOS first): a home window, a chat bar on a global
  shortcut, and a floating status bubble.
- A local app server and a stdio MCP server.

## Try it from source

Requirements: Node 22+, pnpm, and [Ollama](https://ollama.com) with at least
one model. The desktop app also needs Rust.

```bash
pnpm install
pnpm build
node apps/cli/dist/bin.js models
node apps/cli/dist/bin.js chat "What is 17*23? Use the calculator." --demo-tools
```

Desktop app: `pnpm app:dev`, or `pnpm -F @sirus/desktop dev` and open
`http://localhost:5174/?mock=1` for a demo without a model. `pnpm app:build` makes
`SIRUS.app` with the core server bundled as a single executable (see
`apps/desktop/README.md`).

## Repository layout

| Path                                                         | What it is                                                  |
| ------------------------------------------------------------ | ----------------------------------------------------------- |
| `packages/contracts`                                         | Zod schemas and interfaces every other package builds on    |
| `packages/provider`                                          | Model runtime adapters (Ollama, OpenAI-compatible)          |
| `packages/models`                                            | Discovery, capability probe, profiles, residency guard      |
| `packages/loop`                                              | The agent loop: call modes, repair, validation, guards      |
| `packages/policy`                                            | Command classification, path rules, approval verdicts       |
| `packages/tools`, `packages/platform`                        | Files, edits, shell, clipboard, documents, undo             |
| `packages/web`                                               | Search chain and page reading                               |
| `packages/memory`                                            | The shared notes folder: find, create, adopt, write, search |
| `packages/runtime`                                           | The composition root used by every app                      |
| `packages/app-api`                                           | The HTTP + SSE contract between the core and its apps       |
| `apps/cli`, `apps/server`, `apps/mcp-server`, `apps/desktop` | The things you run                                          |

## License

To be decided.
