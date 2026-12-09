import { SirusError } from './errors.js'
import type { ToolDefinition } from './tool-definition.js'
import type { ToolSpec } from './tool-spec.js'

/** The tools a turn may use. Filtering by skill and tool budget happens before it is built. */
export interface ToolRegistry {
  list(): readonly ToolDefinition[]
  specs(): readonly ToolSpec[]
  get(name: string): ToolDefinition | undefined
}

/** An immutable registry; throws `validation` on duplicate tool names. */
export function createToolRegistry(tools: readonly ToolDefinition[]): ToolRegistry {
  const byName = new Map(tools.map((tool) => [tool.spec.name, tool]))
  if (byName.size !== tools.length) {
    const names = tools.map((tool) => tool.spec.name)
    const duplicates = names.filter((name, index) => names.indexOf(name) !== index)
    throw new SirusError('validation', `Duplicate tool names: ${duplicates.join(', ')}`)
  }
  const list = Object.freeze([...tools])
  const specs = Object.freeze(tools.map((tool) => tool.spec))
  return Object.freeze({
    list: () => list,
    specs: () => specs,
    get: (name: string) => byName.get(name),
  })
}
