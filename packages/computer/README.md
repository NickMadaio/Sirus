# @sirus/computer

Computer use and screen awareness for SIRUS: the TypeScript side. It talks to a small native
helper (one per OS) that can read the accessibility tree, run OCR, capture the screen, click, type
and read or set the clipboard. This package never touches the screen itself.

## Pieces

| Piece                      | Files                                                                 | What it does                                                                                                                                                                                |
| -------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Helper protocol and client | `helper-protocol.ts`, `helper-client.ts`, `spawn-helper-transport.ts` | JSON-lines protocol with a Zod schema per method; a client with request ids, timeouts, typed errors and a crash path; a thin child-process transport.                                       |
| App permission broker      | `deny-list.ts`, `app-permissions.ts`, `grant-store.ts`                | A never-use list (password managers, wallets, banking, private browser windows), per-app grants (once or always, read or act) and a pure `decideAppAccess` that returns allow, ask or deny. |
| Sensitive actions          | `sensitive-actions.ts`                                                | Send, delete, submit, pay and settings changes always ask, whatever was granted. Word lists, matched as whole words.                                                                        |
| Perception                 | `perception.ts`, `observation.ts`, `observation-diff.ts`              | Cheapest look first: accessibility tree, then OCR, then a screenshot (vision models only), then grounding (if configured). Text-only rendering and diffs.                                   |
| Screen awareness           | `awareness/`                                                          | Gate, gather, strip secrets, score with the router model, keep a few items. Never stores images.                                                                                            |
| Tools                      | `computer-tools.ts`, `create-computer-tools.ts`                       | `computer_snapshot`, `_look`, `_click`, `_type`, `_key`, `_scroll`, `_open_app`, `_open_url`, `_clipboard_set`, `_paste`, `_wait`.                                                          |

## Using it

```ts
const helper = createHelperClient({ transport: spawnHelperTransport(helperPath) })
const store = await createGrantStore({ persistence, denyList: DEFAULT_DENY_LIST })
const tools = createComputerTools({
  helper,
  broker: createAppBroker(store, DEFAULT_DENY_LIST),
  ask, // shows approval cards to the user
  clock,
  sleep,
  hasVision: false,
})
```

Tools are tagged read or act in `COMPUTER_TOOL_INTENTS`; `readOnlyTools` keeps only the ones that
cannot change anything.

## Screen awareness

`processScreen(screen, task, deps)` runs the five steps. The router package supplies the scorer:
build the prompt with `buildRelevancePrompt`, send it to a model, and return the raw reply, which
must be strict JSON `{"score": 0-3, "reason": "..."}`. Anything else counts as score 0 and stores
nothing. `evaluateAgreement` compares scores with the labelled screens in `src/__fixtures__`.

## Tests

Nothing here starts a real helper or performs a real UI action. Tests use a fake transport, a fake
helper client and a fake user.
