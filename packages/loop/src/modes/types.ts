import type {
  AssistantMessage,
  CallMode,
  ChatMessage,
  ChatRequest,
  ChatStats,
  Think,
  ToolCall,
  ToolSpec,
} from '@sirus/contracts'
import type { RawCall } from '../raw-call.js'
import type { StreamKind } from '../stream-filter.js'

/** One complete model reply, collected from a provider stream. */
export interface ModelReply {
  readonly content: string
  readonly thinking: string
  readonly toolCalls: readonly ToolCall[]
  readonly stats: ChatStats | undefined
}

/** What a mode makes of a reply. */
export type ParsedReply =
  | {
      readonly kind: 'calls'
      readonly calls: readonly RawCall[]
      readonly repairs: readonly string[]
    }
  | { readonly kind: 'final'; readonly answer: string; readonly repairs: readonly string[] }
  | { readonly kind: 'invalid'; readonly reason: string; readonly repairs: readonly string[] }

/** What a request is built from. The loop makes a new one for every request. */
export interface RequestState {
  readonly model: string
  readonly messages: readonly ChatMessage[]
  readonly tools: readonly ToolSpec[]
  readonly numCtx: number
  readonly keepAlive?: number
  readonly temperature?: number
  readonly think?: Think
}

/** One way of getting tool calls out of a model. */
export interface CallModeStrategy {
  readonly mode: CallMode
  /** How the reply's text reads while it streams, so only the visible part is shown early. */
  readonly stream: StreamKind
  /** The system prompt, naming the tools the way this mode needs them named. */
  systemPrompt(tools: readonly ToolSpec[]): string
  buildRequest(state: RequestState): ChatRequest
  /** `offered` are the tool names the model may use. */
  parseReply(reply: ModelReply, offered: readonly string[]): ParsedReply
  /** What to append to the conversation for this reply (its calls carry their final ids). */
  assistantMessage(reply: ModelReply, calls: readonly ToolCall[]): AssistantMessage
  /** How a tool's output goes back to the model. */
  toolMessage(call: ToolCall, content: string): ChatMessage
}
