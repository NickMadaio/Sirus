import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Clock, LoadedModel, ModelInfo, ModelProfile, ModelProvider } from '@sirus/contracts'
import { keepAliveFor, type ProfileStore } from '@sirus/models'
import {
  DEFAULT_POLICY,
  extractFeatures,
  pickModel,
  resolvePolicy,
  route,
  type PolicyTable,
  type RoleAssignments,
  type RoutedDecision,
  type RouterModel,
} from '@sirus/router'
import { isDecisionModel } from '@sirus/decision'
import type { Skill } from './config.js'
import type { DecisionRecord, DecisionRoutingDeps } from './decision-routing.js'
import { decisionFor, settle, settledAlone } from './decision-step.js'
import type { RosterCache } from './roster-cache.js'

/** What is installed and what is in memory, read once per turn. */
export interface ModelView {
  readonly roster: readonly ModelInfo[]
  /** Only on a runtime that has a notion of loading; empty elsewhere. */
  readonly loaded: readonly LoadedModel[]
  readonly profiles: ReadonlyMap<string, ModelProfile>
}

export interface RoutingDeps {
  readonly provider: ModelProvider
  /** Installed models and their details, kept briefly; without it the runtime is asked each time. */
  readonly roster?: RosterCache
  readonly profiles: ProfileStore
  readonly clock: Clock
  readonly keepAliveSeconds: number
  readonly roles: RoleAssignments | undefined
  /** The user's changes to the policy table (settings data). */
  readonly policy: unknown
  /** Whether the computer skill can run. When it cannot, nothing is routed to it on its own. */
  readonly computerAvailable?: boolean
  /**
   * Whether `look_at_screen` can run. When it cannot but the computer skill can, a question about
   * the screen goes to the computer skill instead of chat.
   */
  readonly screenAvailable?: boolean
  /** The apps on this Mac, so a request to operate one of them reaches the computer skill. */
  readonly installedApps?: { names(): Promise<readonly string[]> }
  /** The decision model that routes in orchestrator mode. Absent: the rules decide alone. */
  readonly decision?: DecisionRoutingDeps | undefined
}

export interface DecideInput {
  readonly text: string
  readonly attachments: readonly string[] | undefined
  readonly cwd: string
  readonly skill: Skill | undefined
  readonly orchestrator: boolean
  readonly signal: AbortSignal
}

export interface Routed {
  readonly decision: RoutedDecision
  /** The models, when orchestrator mode read them. */
  readonly view: ModelView | undefined
  /** What the decision model settled, when it was asked and sure of something. */
  readonly picked?: DecisionRecord | undefined
  /** The decision model said to keep the model that would run anyway. */
  readonly stay?: boolean
}

/** Whether `dir` or a folder above it holds a `.git`. */
export function isGitRepo(dir: string): boolean {
  for (let current = dir; ; current = dirname(current)) {
    if (existsSync(join(current, '.git'))) return true
    if (dirname(current) === current) return false
  }
}

export interface Routing {
  readonly table: PolicyTable
  readonly roles: RoleAssignments | undefined
  /** Set when the user's policy was invalid and the shipped table is used instead. */
  readonly warning: string | undefined
  view(signal?: AbortSignal): Promise<ModelView>
  /** The small model that is already loaded, at its own context and keep-alive; else none. */
  routerModel(view: ModelView): RouterModel | undefined
  decide(input: DecideInput): Promise<Routed>
  /** Whether the decision model is configured and installed (so orchestrating can default on). */
  decisionReady(signal?: AbortSignal): Promise<boolean>
}

/** Models that chat; an embedding model is never a candidate. Remembered by digest. */
function chatFilter(
  provider: ModelProvider,
  roster: RosterCache | undefined,
): (info: ModelInfo, signal?: AbortSignal) => Promise<boolean> {
  let known: ReadonlyMap<string, boolean> = new Map()
  return async (info, signal) => {
    const key = `${info.name}@${info.digest}`
    const cached = known.get(key)
    if (cached !== undefined) return cached
    const details =
      roster === undefined ? provider.showModel(info.name, signal) : roster.show(info.name)
    const chats = await details.then((details) => !details.capabilities.embedding).catch(() => true)
    known = new Map([...known, [key, chats]])
    return chats
  }
}

function routerModelFrom(view: ModelView, deps: RoutingDeps): RouterModel | undefined {
  const names = new Set(view.loaded.map((model) => model.name))
  const pick = pickModel({
    role: 'small',
    roster: view.roster.filter((info) => names.has(info.name)),
    loaded: view.loaded,
    profiles: view.profiles,
    needsTools: false,
  })
  const hit = view.loaded.find((model) => model.name === pick?.name)
  // Only a small model that is already loaded: a big one is too slow to route with.
  if (pick?.role !== 'small' || !pick.isLoaded || hit === undefined) return undefined
  const profile = view.profiles.get(pick.name)
  const think = profile === undefined || profile.thinking === 'none' ? 'omit' : false
  const keepAlive = keepAliveFor({
    loaded: view.loaded,
    model: pick.name,
    now: deps.clock.now(),
    configuredSeconds: deps.keepAliveSeconds,
  })
  // The loaded context, never another: a different one would reload the model.
  return { provider: deps.provider, model: pick.name, numCtx: hit.contextLength, keepAlive, think }
}

function loadPolicy(raw: unknown): { table: PolicyTable; warning: string | undefined } {
  if (raw === undefined) return { table: DEFAULT_POLICY, warning: undefined }
  try {
    return { table: resolvePolicy(raw), warning: undefined }
  } catch (error) {
    const why = error instanceof Error ? error.message.split('\n')[0] : 'invalid'
    const warning = `Your router policy was not used (${why}); using the shipped one.`
    return { table: DEFAULT_POLICY, warning }
  }
}

/** The table without the rules that send requests to the computer skill. */
export function withoutComputerRules(table: PolicyTable): PolicyTable {
  return { ...table, rules: table.rules.filter((rule) => rule.skill !== 'computer') }
}

/** The table without the rule that sends screen questions to chat (which could not read it). */
export function withoutScreenRule(table: PolicyTable): PolicyTable {
  return { ...table, rules: table.rules.filter((rule) => rule.id !== 'screen-question') }
}

/** The installed apps' names; none when the computer skill cannot run or they cannot be read. */
async function appNamesFor(deps: RoutingDeps): Promise<readonly string[]> {
  if (deps.computerAvailable === false || deps.installedApps === undefined) return []
  return deps.installedApps.names().catch((): readonly string[] => [])
}

/** The router's view of this machine: its policy, its models, and the routing decision. */
export function createRouting(deps: RoutingDeps): Routing {
  const loaded = loadPolicy(deps.policy)
  const { warning } = loaded
  const computerOff = deps.computerAvailable === false
  const withComputer = computerOff ? withoutComputerRules(loaded.table) : loaded.table
  // With both off, chat can still explain how to turn screen viewing on.
  const screenOnlyViaComputer = deps.screenAvailable === false && !computerOff
  const table = screenOnlyViaComputer ? withoutScreenRule(withComputer) : withComputer
  const isChat = chatFilter(deps.provider, deps.roster)
  async function view(signal?: AbortSignal): Promise<ModelView> {
    const { provider } = deps
    const [all, resident] = await Promise.all([
      deps.roster === undefined ? provider.listModels(signal) : deps.roster.list(),
      provider.loadedModels(signal),
    ])
    const flags = await Promise.all(all.map((info) => isChat(info, signal)))
    // A decision model answers questions; it is never a model to chat with.
    const roster = all.filter(
      (info, index) => flags[index] === true && !isDecisionModel(info.name, deps.decision?.model),
    )
    const entries = await Promise.all(
      roster.map(async (info) => {
        const stored = await deps.profiles.readFresh({
          digest: info.digest,
          runtimeId: provider.id,
          model: info.name,
        })
        return stored === undefined ? [] : ([[info.name, stored]] as const)
      }),
    )
    const loaded =
      provider.kind === 'ollama'
        ? resident.filter((model) => !isDecisionModel(model.name, deps.decision?.model))
        : []
    return { roster, loaded, profiles: new Map(entries.flat()) }
  }
  async function decide(input: DecideInput): Promise<Routed> {
    const explicit = input.skill === undefined || input.skill === 'auto' ? undefined : input.skill
    const appNames = await appNamesFor(deps)
    const features = extractFeatures({
      text: input.text,
      ...(input.attachments === undefined ? {} : { attachments: input.attachments }),
      gitRepo: isGitRepo(input.cwd),
      appNames,
      explicitSkill: explicit,
    })
    if (!input.orchestrator) return { decision: await route({ features, table }), view: undefined }
    const models = await view(input.signal).catch(() => undefined)
    const record = await decisionFor({
      deps: deps.decision,
      view: models,
      features,
      computerOn: !computerOff,
      signal: input.signal,
    })
    const router =
      models === undefined || settledAlone(record) ? undefined : routerModelFrom(models, deps)
    const asked = settle(await route({ features, table, router, signal: input.signal }), record)
    // A router model may name the computer skill although it cannot run: use the table instead.
    const strayed = asked.skill === 'computer' && explicit === undefined && computerOff
    const decision = strayed ? await route({ features, table }) : asked
    const kept = strayed ? undefined : record
    return { decision, view: models, picked: kept, stay: kept?.stay === true }
  }
  async function decisionReady(signal?: AbortSignal): Promise<boolean> {
    const wanted = deps.decision?.model
    if (wanted === undefined) return false
    const all = await (deps.roster === undefined
      ? deps.provider.listModels(signal)
      : deps.roster.list())
    return all.some((info) => info.name === wanted)
  }
  return {
    table,
    roles: deps.roles,
    warning,
    view,
    routerModel: (models) => routerModelFrom(models, deps),
    decide,
    decisionReady: (signal) => decisionReady(signal).catch(() => false),
  }
}
