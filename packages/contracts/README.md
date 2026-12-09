# @sirus/contracts

The shared vocabulary of SIRUS: Zod schemas, the TypeScript types inferred from them, and the
interfaces every other package builds against. Contracts that cross a process boundary are also
published as JSON Schema (draft 2020-12) under `schema/`.

This package has no logic beyond validation and a few small, pure helpers. It depends only on Zod.

## Design rules

- **One concept per file**, each with co-located tests.
- **Zod is the source of truth.** Types come from `z.output` and are wrapped in `DeepReadonly`
  (`Contract<typeof Schema>`), so parsed data cannot be mutated in place.
- **Closed objects.** Schemas are strict: unknown keys are rejected, so drift shows up early.
- **Discriminated unions** for anything with variants: `type` for events, chunks and commands,
  `role` for messages, `ok` for tool results, `kind` for asks.
- **Fail closed.** Approvals approve only what they name. Only `source: 'user'` can approve, so
  text from a page, file, screen or tool can never approve anything.
- **One error type.** Everything throws `SirusError` with a typed `code`; handling depends on
  `code`, never on `message`.
- **Deterministic by injection.** Time (`Clock`) and ids (`IdGen`) are passed in, with fixed
  and sequential versions for tests.
- **Nothing user-specific.** No names, paths, machines, models or keys are built in.

## Contracts

| Area                 | Exports                                                                                                                     | Notes                                                                                                                               |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Building blocks      | `IdSchema`, `IsoTimestampSchema`, `JsonObjectSchema`, `JsonSchemaObjectSchema`, `Contract`, `DeepReadonly`, `parseContract` | `parseContract` throws a `validation` error that names every bad field.                                                             |
| Errors               | `SirusError`, `SIRUS_ERROR_CODES`, `isSirusError`, `toSirusError`, `SirusErrorDataSchema`                                   | `retryable` defaults per code; `toData()` is the boundary form.                                                                     |
| Time and ids         | `Clock`, `systemClock`, `createFixedClock`, `IdGen`, `randomIdGen`, `createSequentialIdGen`                                 |                                                                                                                                     |
| Model I/O            | `ChatMessage`, `ToolSpec`, `ToolCall`, `ChatRequest`, `ProviderChunk`, `ChatStats`                                          | `ChatRequest.numCtx` is required: the context size is always sent. Tool-call arguments are always parsed objects.                   |
| Providers            | `ModelProvider`, `ProviderKind`, `ModelRef`, `ModelInfo`, `LoadedModel`, `ModelDetails`                                     | `chat()` streams chunks and ends with exactly one `done`. Runtime capability labels are recorded, never trusted.                    |
| Profiles             | `ModelProfile`, `ProbeTestResult`, `PROBE_TEST_IDS`, `profileFileName`                                                      | What the capability probe (tests T0 to T10) learned, saved as `profiles/<digest>.json`.                                             |
| Call modes and tiers | `CallMode`, `lowerCallMode`, `meetsCallMode`, `ModelTier`, `TIER_DEFAULTS`, `MIN_AGENT_NUM_CTX`, `COMPACTION_THRESHOLD`     | Modes run from `native` through `json` and `text` to `chatOnly`. Tiers set the default context and step cap.                        |
| Tools                | `ToolDefinition`, `ToolContext`, `ToolResult`, `toolOk`, `toolError`, `defineTool`, `ToolRegistry`, `createToolRegistry`    | `defineTool` builds the JSON Schema params from the Zod input schema, so the two cannot drift. `untrusted` marks text from outside. |
| Permissions          | `PermissionTier`, `SideEffects`, `PolicyDecision`, `tierDecision`                                                           | The tiers are `auto`, `confirm` and `deny`. A policy gate's decision is `run`, `ask` or `block`.                                    |
| Approvals            | `ApprovalRequest`, `ApprovalVerdict`, `ApprovalScope`, `resolveApproval`                                                    | Verdicts can be partial. Items a partial verdict leaves out are denied.                                                             |
| Questions            | `Question`, `Answer`, `validateAnswer`                                                                                      | Questions are about the goal, approvals about capabilities. `assumed` answers come from the harness.                                |
| Asking               | `Ask`, `AskRequest`, `AskResponse`, `askQuestion`, `askApproval`                                                            | The surface implements `Ask`. The helpers check what comes back.                                                                    |
| Trace                | `TraceRecord`, `TraceSink`, `TRACE_KINDS`, `createMemoryTraceSink`, `nullTraceSink`                                         | One JSONL line per record.                                                                                                          |
| Turns                | `TurnEvent` (+ `TurnEventOf`, `TurnEventPayload`), `TurnState`, `Plan`, `Artifact`, `Source`, `TurnResult`, `TurnCommand`   | Every event shares the envelope `{ turnId, seq, ts, parentId? }`. Commands flow in: steering, answers, pause, cancel and takeover.  |
| Event helpers        | `createEventSequencer`, `checkTurnStream`                                                                                   | The sequencer stamps and validates events. The stream checker enforces the stream rules.                                            |
| Loop                 | `TurnInput`, `TurnOptions`, `resolveTurnOptions`, `LOOP_LIMITS`, `TurnDeps`, `RunTurn`, `PolicyGate`, `TurnInbox`           | Types only: the loop package implements `RunTurn`.                                                                                  |
| Tasks                | `TaskRecord`                                                                                                                | Long-running task state, persisted so clients can poll it after a restart.                                                          |

### Turn stream rules

A `RunTurn` stream starts with `turn.started` at `seq` 0 and numbers its events without gaps.
Every event carries the same `turnId`, and time never goes backwards. The stream has exactly one
`final` and ends with a terminal `turn.state` (`done`, `failed` or `cancelled`), with nothing
after it. Each `tool.result` closes one earlier `tool.call` with the same `callId`. Failures
become `error` and `final` events, so the iterator itself throws only for bugs. `checkTurnStream`
checks all of this.

## JSON Schema

```sh
pnpm --filter @sirus/contracts emit-schemas
```

This regenerates `schema/*.schema.json` for every contract in `CONTRACT_NAMES`. A test fails if
the committed files drift from the Zod schemas, or if a stale file is left behind. In-process
shapes (`ChatRequest`, `ProviderChunk`) are not published.

## Testing helpers

`@sirus/contracts/testing` exports `sampleProfile(patch?)`, a complete, valid `ModelProfile` for
an imaginary model. It is for tests only, not product code.
