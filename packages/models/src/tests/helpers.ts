import type {
  ChatMessage,
  ChatStats,
  ProbeTestId,
  ProbeTestResult,
  ToolCall,
} from '@sirus/contracts'

export function result(
  id: ProbeTestId,
  name: string,
  pass: boolean | null,
  measure: Readonly<Record<string, unknown>>,
  notes: readonly string[] = [],
): ProbeTestResult {
  return { id, name, pass, measure, notes }
}

export function round(value: number, digits = 2): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

export const user = (content: string): ChatMessage => ({ role: 'user', content })
export const system = (content: string): ChatMessage => ({ role: 'system', content })

/** The pair of messages that feeds a fake tool result back to the model. */
export function toolExchange(call: ToolCall, resultJson: unknown): readonly ChatMessage[] {
  return [
    { role: 'assistant', content: '', toolCalls: [call] },
    { role: 'tool', content: JSON.stringify(resultJson), toolCallId: call.id, name: call.name },
  ]
}

/** Generation speed from the runtime's own timing; 0 when it reported none. */
export function tokensPerSecond(stats: ChatStats | undefined): number {
  if (!stats?.evalDurationMs || stats.evalDurationMs <= 0) return 0
  return (stats.evalTokens / stats.evalDurationMs) * 1000
}

export function promptTokensPerSecond(stats: ChatStats | undefined): number {
  if (!stats?.promptEvalDurationMs || stats.promptEvalDurationMs <= 0) return 0
  return (stats.promptTokens / stats.promptEvalDurationMs) * 1000
}

export function lowerString(value: unknown): string {
  return typeof value === 'string' ? value.toLowerCase() : ''
}
