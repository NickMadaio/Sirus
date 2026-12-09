import { createPathPolicy, type PathPolicy } from '../paths.js'
import type { CommandContext } from '../commands/args.js'

export const HOME = '/Users/tester'
export const WORKSPACE = '/Users/tester/project'

/** A made-up machine: nothing here touches the real home folder or process environment. */
export const FAKE_ENV = Object.freeze({ HOME, PWD: WORKSPACE, USER: 'tester' })

/** Symlinks in the fake file system: link path -> target. */
export const FAKE_LINKS: Readonly<Record<string, string>> = Object.freeze({
  '/Users/tester/project/escape': '/Users/tester/.ssh',
  '/Users/tester/project/to-etc': '/etc',
  '/Users/tester/project/inside': '/Users/tester/project/src',
  '/tmp': '/private/tmp',
  '/etc': '/private/etc',
})

export function fakeRealpath(links: Readonly<Record<string, string>> = FAKE_LINKS) {
  return (path: string): string => {
    const hit = Object.entries(links).find(([link]) => path === link || path.startsWith(`${link}/`))
    if (!hit) return path
    return `${hit[1]}${path.slice(hit[0].length)}`
  }
}

export function fakePaths(extraProtected: readonly string[] = []): PathPolicy {
  return createPathPolicy({
    workspaceRoots: [WORKSPACE],
    protectedPaths: extraProtected,
    env: FAKE_ENV,
    realpath: fakeRealpath(),
  })
}

export function fakeContext(patch: Partial<CommandContext> = {}): CommandContext {
  return { cwd: WORKSPACE, env: FAKE_ENV, paths: fakePaths(), sudoTier: 'deny', ...patch }
}
