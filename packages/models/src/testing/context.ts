import { createFixedClock } from '@sirus/contracts'
import type { ProbeContext } from '../chat-outcome.js'
import {
  createScriptedProvider,
  modelDetails,
  type ScriptedOptions,
  type ScriptedProvider,
} from './scripted-provider.js'

export interface TestContext {
  readonly ctx: ProbeContext
  readonly provider: ScriptedProvider
}

export function makeContext(
  script: ScriptedOptions['script'],
  patch: Partial<ProbeContext> = {},
): TestContext {
  const provider = createScriptedProvider({ script })
  const ctx: ProbeContext = {
    provider,
    model: 'example:9b',
    numCtx: 16384,
    keepAlive: 86400,
    clock: createFixedClock(1_000_000, 100),
    signal: new AbortController().signal,
    details: modelDetails('example:9b'),
    ...patch,
  }
  return { ctx, provider }
}
