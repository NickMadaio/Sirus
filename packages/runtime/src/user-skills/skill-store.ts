import {
  MAX_SKILLS,
  SHADOWED_MESSAGE,
  UNTRUSTED_PROJECT_MESSAGE,
  projectSkillsDir,
  type BrokenSkill,
  type LoadedSkill,
  type ScanEntry,
  type SkillSource,
} from './skill-format.js'
import { scanSkillsRoot } from './skill-scan.js'

/** A project whose `.sirus/skills` may be read. */
export interface SkillProject {
  readonly id: string
  readonly folder: string
}

/** Everything found for one turn: usable skills (global over project) and the unusable ones. */
export interface SkillSnapshot {
  /**
   * Valid skills, by name, at most `MAX_SKILLS`: the global ones and the trusted project's. A
   * project skill whose name a global skill has is in `broken`, never here.
   */
  readonly skills: readonly LoadedSkill[]
  readonly broken: readonly BrokenSkill[]
  /** The project's skills, set aside because the project is not trusted for skills. */
  readonly untrusted: readonly ScanEntry[]
  /** Names the user switched off. */
  readonly disabled: ReadonlySet<string>
}

export interface SkillStoreOptions {
  /** The global skills folder (`<home>/SIRUS/Skills` unless config says otherwise). */
  readonly globalDir: string
  /** Skill names the user switched off. */
  readonly disabled: readonly string[]
  /** Ids of the projects whose own skills may be used. */
  readonly trustedProjects?: readonly string[]
  readonly now: () => number
  /** How long a scan is reused. Default 2 seconds: a dropped-in skill shows up on the next turn. */
  readonly ttlMs?: number
}

export interface SkillStore {
  /** The skills for a turn: global ones, and the project's (when trusted) when it is given. */
  snapshot(project?: SkillProject): Promise<SkillSnapshot>
  /** Forget what was scanned (after a skill is made). */
  invalidate(): void
  readonly globalDir: string
}

/** The skills the model may use this turn: valid and not switched off. */
export const enabledSkills = (snapshot: SkillSnapshot): readonly LoadedSkill[] =>
  snapshot.skills.filter((skill) => !snapshot.disabled.has(skill.name))

const byName = (a: { readonly name: string }, b: { readonly name: string }): number =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0

interface Deduped {
  readonly valid: readonly LoadedSkill[]
  readonly broken: readonly BrokenSkill[]
}

/** One root's entries: valid ones by name (the first folder of a name wins), and the rest. */
function dedupe(entries: readonly ScanEntry[]): Deduped {
  const valid: LoadedSkill[] = []
  const broken: BrokenSkill[] = entries.filter((entry): entry is BrokenSkill => !entry.valid)
  for (const entry of entries) {
    if (!entry.valid) continue
    if (valid.some((kept) => kept.name === entry.name)) {
      broken.push({
        valid: false,
        name: entry.name,
        source: entry.source,
        folder: entry.folder,
        problems: [`Another skill folder already uses the name "${entry.name}".`],
      })
    } else valid.push(entry)
  }
  return { valid, broken }
}

const shadowed = (entry: LoadedSkill): BrokenSkill => ({
  valid: false,
  name: entry.name,
  source: entry.source,
  folder: entry.folder,
  problems: [SHADOWED_MESSAGE],
})

/**
 * Merge the two roots. A global skill wins a name clash, and the project's skill is reported
 * with a problem. Without trust the project's skills are only set aside. The total is capped.
 */
export function mergeScans(
  global: readonly ScanEntry[],
  project: readonly ScanEntry[],
  disabled: ReadonlySet<string>,
  trusted = true,
): SkillSnapshot {
  const fromGlobal = dedupe(global)
  if (!trusted) {
    return {
      skills: [...fromGlobal.valid].sort(byName).slice(0, MAX_SKILLS),
      broken: fromGlobal.broken,
      untrusted: project,
      disabled,
    }
  }
  const fromProject = dedupe(project)
  const taken = new Set(fromGlobal.valid.map((skill) => skill.name))
  const clashing = fromProject.valid.filter((skill) => taken.has(skill.name))
  const usable = fromProject.valid.filter((skill) => !taken.has(skill.name))
  return {
    skills: [...fromGlobal.valid, ...usable].sort(byName).slice(0, MAX_SKILLS),
    broken: [...fromProject.broken, ...clashing.map(shadowed), ...fromGlobal.broken],
    untrusted: [],
    disabled,
  }
}

/** Why `name` cannot be used this turn, or `undefined` when it can. */
export function refusalFor(snapshot: SkillSnapshot, name: string): string | undefined {
  const known = snapshot.skills.find((skill) => skill.name === name)
  if (known !== undefined) {
    return snapshot.disabled.has(name)
      ? `The skill ${name} is switched off in Settings.`
      : undefined
  }
  const problem = snapshot.broken.find((entry) => entry.name === name)?.problems[0]
  if (problem !== undefined) return `The skill ${name} couldn't be loaded: ${problem}`
  if (snapshot.untrusted.some((entry) => entry.name === name)) return UNTRUSTED_PROJECT_MESSAGE
  return `No skill named ${name}.`
}

interface CachedScan {
  readonly at: number
  readonly entries: Promise<readonly ScanEntry[]>
}

/** Scans on demand and reuses each root's scan for a short while. Never throws. */
export function createSkillStore(options: SkillStoreOptions): SkillStore {
  const ttl = options.ttlMs ?? 2000
  const disabled: ReadonlySet<string> = new Set(options.disabled)
  const trustedProjects: ReadonlySet<string> = new Set(options.trustedProjects ?? [])
  let cache: ReadonlyMap<string, CachedScan> = new Map()
  const scan = (root: string, source: SkillSource): Promise<readonly ScanEntry[]> => {
    const now = options.now()
    const hit = cache.get(root)
    if (hit !== undefined && now - hit.at < ttl) return hit.entries
    const entries = scanSkillsRoot(root, source).catch((): readonly ScanEntry[] => [
      {
        valid: false,
        name: source === 'global' ? 'Skills folder' : 'Project skills folder',
        source,
        folder: root,
        problems: ['The skills folder cannot be read.'],
      },
    ])
    const fresh = [...cache].filter(([key, value]) => key !== root && now - value.at < ttl)
    cache = new Map([...fresh, [root, { at: now, entries }]])
    return entries
  }
  return {
    globalDir: options.globalDir,
    async snapshot(project) {
      const [global, own] = await Promise.all([
        scan(options.globalDir, 'global'),
        project === undefined
          ? Promise.resolve([])
          : scan(projectSkillsDir(project.folder), 'project'),
      ])
      return mergeScans(
        global,
        own,
        disabled,
        project !== undefined && trustedProjects.has(project.id),
      )
    },
    invalidate() {
      cache = new Map()
    },
  }
}
