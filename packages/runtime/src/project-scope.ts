import type { PolicyDecision, PolicyGate } from '@sirus/contracts'
import type { AssessingPolicyGate } from '@sirus/policy'
import type { ProjectRecord } from './project-store.js'

/** Where a turn works and which folders its tools may change. */
export interface TurnScope {
  /** The working folder of the turn. */
  readonly cwd: string
  /** The folders the tools and the policy gate treat as "this project". */
  readonly roots: readonly string[]
  /** When true, a change outside `roots` is blocked, not just asked about. */
  readonly confined: boolean
}

/** The part of a scope the assembly needs to build a gate and tools. */
export type ScopeRoots = Pick<TurnScope, 'roots' | 'confined'>

export interface ScopeInput {
  readonly project: ProjectRecord
  readonly generalFolder: string
  /** The folders from settings; only General (and chats that live in General) may use them. */
  readonly workspaceRoots: readonly string[]
}

/**
 * A folder project is confined to its own folder. General, and chats whose project works in the
 * General folder (those from before projects had folders), keep the General folder plus the
 * folders from settings, and ask before leaving them, as they always did.
 */
export function scopeFor(input: ScopeInput): TurnScope {
  const { project, generalFolder } = input
  if (project.kind === 'general' || project.folder === generalFolder) {
    return {
      cwd: generalFolder,
      roots: [...new Set([generalFolder, ...input.workspaceRoots])],
      confined: false,
    }
  }
  return { cwd: project.folder, roots: [project.folder], confined: true }
}

/** Effects that change something (a path zone of `unknown` is one that could not be worked out); reading elsewhere still asks, it is not blocked here. */
const CHANGING = new Set(['write', 'delete', 'move', 'copy', 'permissions'])

/**
 * Turn "outside this project" from an ask into a block: a confined turn can never change a file
 * outside its folder, whatever the user is asked or answers. Everything else is the gate's call.
 */
export function confineWrites(gate: AssessingPolicyGate): PolicyGate {
  return {
    decide(call, tool, input) {
      const assessment = gate.assess(call, tool, input)
      const outside = assessment.parts
        .flatMap((part) => part.effects)
        .filter((effect) => CHANGING.has(effect.kind))
        .flatMap((effect) => effect.paths)
        .find((entry) => entry.zone !== 'workspace')
      if (outside === undefined) {
        const { decision, lines } = assessment
        return Promise.resolve(lines.length === 0 ? decision : { ...decision, lines })
      }
      const blocked: PolicyDecision = {
        action: 'block',
        reason: `Blocked: ${call.name} would change ${outside.path}, which is outside this project's folder or cannot be placed inside it`,
      }
      return Promise.resolve({
        ...blocked,
        lines: ['Changes files outside this project folder, which SIRUS does not allow'],
      })
    },
  }
}
