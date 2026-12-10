import {
  SirusError,
  type PermissionTier,
  type PolicyDecision,
  type PolicyGate,
  type ToolCall,
  type ToolDefinition,
  type TurnInput,
} from '@sirus/contracts'
import type { CommandContext } from './commands/args.js'
import { classifyShell } from './classify-shell.js'
import { explain } from './explain.js'
import type { Env } from './expand.js'
import { createPathPolicy, type PathPolicy, type ProtectedPathSpec } from './paths.js'
import { classifyUrlCall } from './url-call.js'
import { classifyFileCall, type FileToolSpec } from './file-call.js'
import { applyRules, NO_RULES, parseRuleLayers, type RuleLayers } from './rules.js'
import { maxTier, type Effect, type Part } from './risk.js'

export interface PolicyGateOptions {
  /** Folders SIRUS may work in freely. */
  readonly workspaceRoots: readonly string[]
  /** Extra protected places (the brain folder, SIRUS's own data files): absolute paths or specs. */
  readonly protectedPaths?: readonly (string | ProtectedPathSpec)[]
  /** The environment used to expand `~` and `$VAR`. Never read from the real process. */
  readonly env: Env
  /** Follow symlinks. May throw for paths that do not exist. */
  readonly realpath: (path: string) => string
  /** Rule layers, or a function returning the current ones (so session grants can change). */
  readonly rules?: unknown
  /** Shell tools: tool name -> the argument holding the command line. */
  readonly shellTools?: Readonly<Record<string, string>>
  /** File tools: tool name -> the arguments that hold paths, and whether the tool writes. */
  readonly fileTools?: Readonly<Record<string, FileToolSpec>>
  /** Tools that open an address: tool name -> the argument holding the URL. Long or encoded-looking addresses ask. */
  readonly urlTools?: Readonly<Record<string, string>>
  /** What `sudo` and friends get. Default `deny`; `confirm` asks each time. */
  readonly sudo?: 'deny' | 'confirm'
  /** Let the project's own rules lift `confirm` to `auto`. Off by default. */
  readonly trustProjectAllows?: boolean
}

/** A decision with everything the card and the trace need. */
export interface PolicyAssessment {
  readonly decision: PolicyDecision
  readonly tier: PermissionTier
  readonly reasons: readonly string[]
  /** Short plain-English lines for the approval card. */
  readonly lines: readonly string[]
  readonly parts: readonly Part[]
}

export interface AssessingPolicyGate extends PolicyGate {
  /** The same decision as `decide`, with its parts and card lines, computed synchronously. */
  assess(call: ToolCall, tool: ToolDefinition, input: TurnInput): PolicyAssessment
}

const ACTION: Readonly<Record<PermissionTier, PolicyDecision['action']>> = {
  auto: 'run',
  confirm: 'ask',
  deny: 'block',
}

function toAssessment(parts: readonly Part[], fallback: string): PolicyAssessment {
  const tier = parts.reduce<PermissionTier>((acc, part) => maxTier(acc, part.tier), 'auto')
  const flagged = parts.filter((part) => part.tier !== 'auto' || part.reasons.length > 0)
  const reasons = [...new Set(flagged.flatMap((part) => part.reasons))]
  const reason = reasons.length > 0 ? reasons.join('; ') : fallback
  const lines = explain({ tier, parts, reasons })
  return { decision: { action: ACTION[tier], reason }, tier, reasons, lines, parts }
}

const single = (tier: PermissionTier, reason: string): Part => ({
  tier,
  reasons: [reason],
  effects: [] as readonly Effect[],
  liftable: tier !== 'deny',
  sensitive: false,
  network: false,
  text: '',
  paths: [],
})

function checkOptions(options: PolicyGateOptions): void {
  const home = options.env.HOME
  if (!home?.startsWith('/')) {
    throw new SirusError('validation', 'The policy gate needs env.HOME to be an absolute path')
  }
  if (
    options.workspaceRoots.length === 0 ||
    options.workspaceRoots.some((r) => !r.startsWith('/'))
  ) {
    throw new SirusError('validation', 'The policy gate needs absolute workspace roots')
  }
}

export function createPolicyGate(options: PolicyGateOptions): AssessingPolicyGate {
  checkOptions(options)
  const paths: PathPolicy = createPathPolicy(options)
  const currentRules = (): RuleLayers => {
    const source =
      typeof options.rules === 'function' ? (options.rules as () => unknown)() : options.rules
    return source === undefined ? NO_RULES : parseRuleLayers(source)
  }
  if (typeof options.rules !== 'function') currentRules()
  const shellCtx = (cwd: string): CommandContext => ({
    cwd,
    env: options.env,
    paths,
    sudoTier: options.sudo ?? 'deny',
  })

  const assess = (call: ToolCall, tool: ToolDefinition, input: TurnInput): PolicyAssessment => {
    const layers = currentRules()
    const ruleOptions = {
      env: options.env,
      trustProjectAllows: options.trustProjectAllows === true,
    }
    const lift = (part: Part, command?: string): Part => {
      const subject = {
        tool: call.name,
        paths: part.paths,
        ...(command === undefined ? {} : { command }),
      }
      const outcome = applyRules(part, subject, layers, ruleOptions)
      const asked = outcome.askedByRule === true ? { askedByRule: true } : {}
      if (outcome.tier === part.tier)
        return outcome.reasons.length > 0
          ? { ...part, ...asked, reasons: [...part.reasons, ...outcome.reasons] }
          : part
      return { ...part, ...asked, tier: outcome.tier, reasons: outcome.reasons }
    }
    const argName = options.shellTools?.[call.name]
    if (tool.tier === 'deny')
      return toAssessment([single('deny', `${call.name} is not allowed`)], 'blocked')
    if (argName !== undefined)
      return assessShell(call, argName, input.cwd, shellCtx(input.cwd), lift)
    const fileSpec = options.fileTools?.[call.name]
    if (fileSpec !== undefined) {
      const part = classifyFileCall(call, fileSpec, {
        cwd: input.cwd,
        env: options.env,
        paths,
        tool,
      })
      return toAssessment([lift(part)], 'allowed')
    }
    const urlArg = options.urlTools?.[call.name]
    if (urlArg !== undefined) {
      const finding = classifyUrlCall(call, urlArg)
      const base = single(tool.tier, `${call.name} is a ${tool.tier} tool`)
      const part: Part =
        finding.tier === 'auto'
          ? base
          : { ...base, ...finding, tier: maxTier(tool.tier, finding.tier), text: call.name }
      return toAssessment([lift(part)], 'allowed')
    }
    return toAssessment(
      [lift(single(tool.tier, `${call.name} is a ${tool.tier} tool`), undefined)],
      'allowed',
    )
  }

  return {
    assess,
    decide: (call, tool, input) => Promise.resolve(assess(call, tool, input).decision),
  }
}

function assessShell(
  call: ToolCall,
  argName: string,
  cwd: string,
  ctx: CommandContext,
  lift: (part: Part, command?: string) => Part,
): PolicyAssessment {
  const command = call.arguments[argName]
  if (typeof command !== 'string') {
    const part = single('confirm', `The "${argName}" argument is not a command line SIRUS can read`)
    return toAssessment([{ ...part, liftable: false }], 'unreadable')
  }
  const { parts } = classifyShell(command, ctx)
  if (parts.length === 0) return toAssessment([], 'nothing to run')
  return toAssessment(
    parts.map((part) => lift(part, part.text)),
    'every command is read-only',
  )
}
