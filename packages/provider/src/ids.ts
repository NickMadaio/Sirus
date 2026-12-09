import { type IdGen, type ToolCall, randomIdGen } from '@sirus/contracts'

export interface RawToolCall {
  readonly id?: string | undefined
  readonly name: string
  readonly arguments: Readonly<Record<string, unknown>>
}

/** Normalise one call to the contract shape, generating an id when the runtime sent none. */
export function normalizeToolCall(call: RawToolCall, ids: IdGen = randomIdGen): ToolCall {
  const id =
    call.id === undefined || call.id === '' || /\s/.test(call.id) ? ids.next('call') : call.id
  return { id, name: call.name, arguments: call.arguments }
}
