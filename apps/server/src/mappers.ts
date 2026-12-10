import type {
  Health,
  ModelSummary,
  ProjectSummary,
  SessionSummary as ApiSession,
  SkillInfo,
} from '@sirus/app-api'
import { CallModeSchema, ModelTierSchema } from '@sirus/contracts'
import type {
  Health as CoreHealth,
  ModelsReport,
  ProjectWithCount as CoreProject,
  SessionSummary as CoreSession,
  SkillListing,
} from '@sirus/runtime'

/** The core's session summary as the app sees it (no history, no turn ids). */
export function toApiSession(session: CoreSession): ApiSession {
  return {
    id: session.id,
    title: session.title,
    projectId: session.projectId,
    ...(session.mode === undefined ? {} : { mode: session.mode }),
    updatedAt: session.updatedAt,
    state: session.state,
  }
}

export function toApiHealth(health: CoreHealth, version: string): Health {
  const { kind, baseUrl, reachable } = health.runtime
  return { ok: health.ok, version, runtime: { kind, url: baseUrl, reachable } }
}

function toApiModel(model: ModelsReport['models'][number]): ModelSummary {
  const has = (name: string): boolean => model.capabilities.includes(name)
  const callMode = CallModeSchema.safeParse(model.profile?.callMode)
  const tier = ModelTierSchema.safeParse(model.profile?.tier)
  const profile =
    model.profile !== null && callMode.success && tier.success
      ? { callMode: callMode.data, tier: tier.data, toolBudget: model.profile.toolBudget }
      : undefined
  return {
    name: model.name,
    sizeBytes: model.sizeBytes,
    ...(model.family === null || model.family === '' ? {} : { family: model.family }),
    capabilities: {
      tools: has('tools'),
      vision: has('vision'),
      thinking: has('thinking'),
      embedding: has('embedding'),
    },
    loaded: model.loaded !== null,
    ownedBySirus: model.ownedBySirus,
    ...(model.loaded === null
      ? {}
      : { contextLength: model.loaded.contextLength, loadedBytes: model.loaded.memoryBytes }),
    ...(profile === undefined ? {} : { profile }),
    ...(model.loadFit === null ? {} : { loadFit: model.loadFit }),
  }
}

export function toApiModels(report: ModelsReport): ModelSummary[] {
  return report.models.map(toApiModel)
}

const NEEDS_YOU: ReadonlySet<string> = new Set(['waiting_input', 'waiting_approval'])

/** A project with how many of its chats are waiting on the user. */
export function toApiProject(
  project: CoreProject,
  sessions: readonly CoreSession[],
): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    sessionCount: project.sessionCount,
    needsYou: sessions.filter((s) => s.projectId === project.id && NEEDS_YOU.has(s.state)).length,
    folder: project.folder,
    kind: project.kind,
  }
}

export function toApiProjects(
  projects: readonly CoreProject[],
  sessions: readonly CoreSession[],
): ProjectSummary[] {
  return projects.map((project) => toApiProject(project, sessions))
}

/** A skill as the app lists it; `problems` is there only for a skill that cannot be used. */
export function toApiSkill(skill: SkillListing): SkillInfo {
  const { name, description, source, folder, enabled, trusted } = skill
  return {
    name,
    description,
    source,
    folder,
    enabled,
    trusted,
    ...(skill.problems === undefined ? {} : { problems: [...skill.problems] }),
  }
}
