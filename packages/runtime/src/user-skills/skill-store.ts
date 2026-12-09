import {
  MAX_SKILLS,
  projectSkillsDir,
  type BrokenSkill,
  type LoadedSkill,
  type ScanEntry,
  type SkillSource,
} from './skill-format.js'
import { scanSkillsRoot } from './skill-scan.js'

/** Everything found for one turn: usable skills (project over global) and the unusable ones. */
export interface SkillSnapshot {
  /** Valid skills, by name, at most `MAX_SKILLS`; a project skill replaced a global one of its name. */
  readonly skills: readonly LoadedSkill[]
  readonly broken: readonly BrokenSkill[]
  /** Names the user switched off. */
  readonly disabled: ReadonlySet<string>
}

export interface SkillStoreOptions {
  /** The global skills folder (`<home>/SIRUS/Skills` unless config says otherwise). */
  readonly globalDir: string
  /** Skill names the user switched off. */
  readonly disabled: readonly string[]
  readonly now: () => number
  /** How long a scan is reused. Default 2 seconds: a dropped-in skill shows up on the next turn. */
  readonly ttlMs?: number
}

export interface SkillStore {
  /** The skills for a turn: global ones, and the project's when its folder is given. */
  snapshot(projectFolder?: string): Promise<SkillSnapshot>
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

/** Merge the two roots: the project wins a name clash, and the total is capped. */
export function mergeScans(
  global: readonly ScanEntry[],
  project: readonly ScanEntry[],
  disabled: ReadonlySet<string>,
): SkillSnapshot {
  const fromGlobal = dedupe(global)
  const fromProject = dedupe(project)
  const taken = new Set(fromProject.valid.map((skill) => skill.name))
  const skills = [...fromProject.valid, ...fromGlobal.valid.filter((s) => !taken.has(s.name))]
  return {
    skills: skills.sort(byName).slice(0, MAX_SKILLS),
    broken: [...fromProject.broken, ...fromGlobal.broken],
    disabled,
  }
}

interface CachedScan {
  readonly at: number
  readonly entries: Promise<readonly ScanEntry[]>
}

/** Scans on demand and reuses each root's scan for a short while. Never throws. */
export function createSkillStore(options: SkillStoreOptions): SkillStore {
  const ttl = options.ttlMs ?? 2000
  const disabled: ReadonlySet<string> = new Set(options.disabled)
  let cache: ReadonlyMap<string, CachedScan> = new Map()
  const scan = (root: string, source: SkillSource): Promise<readonly ScanEntry[]> => {
    const now = options.now()
    const hit = cache.get(root)
    if (hit !== undefined && now - hit.at < ttl) return hit.entries
    const entries = scanSkillsRoot(root, source).catch((): readonly ScanEntry[] => [])
    const fresh = [...cache].filter(([key, value]) => key !== root && now - value.at < ttl)
    cache = new Map([...fresh, [root, { at: now, entries }]])
    return entries
  }
  return {
    globalDir: options.globalDir,
    async snapshot(projectFolder) {
      const [global, project] = await Promise.all([
        scan(options.globalDir, 'global'),
        projectFolder === undefined
          ? Promise.resolve([])
          : scan(projectSkillsDir(projectFolder), 'project'),
      ])
      return mergeScans(global, project, disabled)
    },
    invalidate() {
      cache = new Map()
    },
  }
}
