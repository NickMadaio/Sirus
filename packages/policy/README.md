# @sirus/policy

The permission gate: every tool call is classified as `run`, `ask` or `block` before it executes.

## What the gate checks

- **Shell commands** are parsed and classified part by part (see `src/commands`).
- **File tools** (`fileTools`): writes outside the workspace ask, writes to protected places are
  blocked. Reads are free only inside the workspace roots; a read anywhere else asks with the card
  line "Reads a file outside your workspace", and a read of a secret place (keys, history, and
  SIRUS's own `server.json`, `settings.json`, `sessions/`, `checkpoints/`, `trash/`,
  `mcp-tasks/`) asks as before. `protectedPaths` takes plain paths or `{ path, reason, secret }`.
- **Address tools** (`urlTools`): an address whose path or query is over 512 characters, or that
  holds a run of more than 200 base64 or hex-looking characters, asks first.

## Exfiltration: what is covered and what is not

A prompt-injected page can try to make a research turn read a private file and then send its
text out inside an address. The layers against it are: reads outside the workspace ask (so the
file is not read silently), `read_page` asks when its address did not come from the user or a
search (that rule lives in `@sirus/runtime`, `url-provenance.ts`), and the long/encoded address
heuristic above.

Known gap: these are heuristics, not a seal. Data can still leave in small pieces, for example
inside the `web_search` query itself (the search engine sees it), in a hostname label, or spread
over many short requests. Reads of the user's own files are the thing the gate keeps gated.
