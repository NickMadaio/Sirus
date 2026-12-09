import {
  defineTool,
  toolOk,
  type ToolCall,
  type ToolDefinition,
  type TurnInput,
} from '@sirus/contracts'
import { z } from 'zod'
import { createPolicyGate, type AssessingPolicyGate, type PolicyGateOptions } from '../gate.js'
import { FAKE_ENV, fakeRealpath, WORKSPACE } from './env.js'

export const shellTool: ToolDefinition = defineTool({
  name: 'shell',
  description: 'Run a shell command',
  inputSchema: z.object({ command: z.string() }),
  tier: 'confirm',
  sideEffects: 'local',
  run: () => Promise.resolve(toolOk('')),
})

export function toolWith(
  name: string,
  tier: 'auto' | 'confirm' | 'deny' = 'confirm',
): ToolDefinition {
  return { ...shellTool, spec: { ...shellTool.spec, name }, tier }
}

export const turnInput = (cwd = WORKSPACE): TurnInput =>
  ({
    turnId: 'turn_1',
    mode: 'work',
    cwd,
    model: { provider: 'ollama', model: 'm' },
    history: [],
    text: 'hi',
  }) as unknown as TurnInput

export const callOf = (name: string, args: Record<string, unknown>): ToolCall => ({
  id: 'call_1',
  name,
  arguments: args,
})

export function testGate(patch: Partial<PolicyGateOptions> = {}): AssessingPolicyGate {
  return createPolicyGate({
    workspaceRoots: [WORKSPACE],
    env: FAKE_ENV,
    realpath: fakeRealpath(),
    shellTools: { shell: 'command' },
    fileTools: {
      write_file: { pathArgs: ['path'], write: true },
      read_file: { pathArgs: ['path'], write: false },
      delete_files: { pathArgs: ['paths'], write: true },
    },
    ...patch,
  })
}

export function tierOf(command: string, gate: AssessingPolicyGate = testGate()) {
  return gate.assess(callOf('shell', { command }), shellTool, turnInput())
}
