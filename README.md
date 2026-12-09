# SIRUS

**Give your local models real tools.**

SIRUS is a model-agnostic agent harness, in early development. The goal: point
it at any model you run locally, and it gives that model the abilities of a
modern AI agent. Planned:

- **Research.** Web search, full-page reading, a real browser, and discussion
  threads (Reddit, Hacker News, YouTube, X opt-in), with cited answers.
- **Coding help.** Read and edit code, run tests and commands, and put a
  snippet straight onto your clipboard.
- **Computer use.** Operate desktop apps through the accessibility tree first,
  with screenshots only when needed. Each app needs permission first.
- **Files and documents.** PDFs, Word files, notes.
- **Memory.** Compacts long chats and files what matters into an Obsidian
  vault, so you can refer back to it later.

## Why

Local models are good enough to be useful, but most tools give them only a
chat box. Each model also handles tool calls differently, and some barely
handle them at all. SIRUS will test every model you install and save what it
can do. It will then adapt: native tool calls, schema-constrained JSON, or a forgiving
text format with repair. So the same tools work whichever model you plug in.

## Planned highlights

- **Any model.** An automatic capability probe runs per model, and nothing is
  hard-coded to a model name.
- **A router.** A small, always-loaded model picks the right model for each
  request. It can hand work to a bigger model as a sub-agent, and asks before
  loading a slow one.
- **Safe by design.** Permissions are enforced in code, not in prompts. Risky
  commands are blocked, approval cards are short, partial approvals work ("only
  these two"), and every edit can be undone.
- **MCP native.** Plug in any MCP server as tools, or drive SIRUS itself as an
  MCP server from another assistant.
- **Cross-platform.** macOS and Windows, with no cloud service of its own.

## Status

Early development. Nothing is ready to install yet. This README will gain
install and usage steps when there's something to run.

## License

To be decided.
