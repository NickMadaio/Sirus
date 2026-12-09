import { confirmFinding, denyFinding, mergeFindings, SAFE, type Finding } from '../risk.js'
import { type HandlerInput } from './args.js'

const READ_ONLY = new Set([
  'status',
  'log',
  'diff',
  'show',
  'rev-parse',
  'ls-files',
  'blame',
  'describe',
  'shortlog',
  'ls-tree',
  'cat-file',
  'grep',
  'name-rev',
  'rev-list',
  'for-each-ref',
  'diff-tree',
  'diff-index',
  'diff-files',
  'merge-base',
  'show-ref',
  'check-ignore',
  'count-objects',
  'whatchanged',
  'version',
  'help',
  'show-branch',
  'cherry',
  'annotate',
  'range-diff',
  'var',
  'verify-commit',
  'verify-tag',
])

const GLOBAL_VALUE_OPTIONS = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--config-env',
  '--super-prefix',
])

const MUTATION_REASON: Readonly<Record<string, string>> = {
  commit: 'Records a commit',
  add: 'Stages changes',
  push: 'Sends commits to a remote',
  pull: 'Fetches and merges from a remote',
  fetch: 'Downloads from a remote',
  merge: 'Merges branches',
  rebase: 'Rewrites history',
  reset: 'Moves the branch and may discard changes',
  checkout: 'Switches branches or overwrites files',
  switch: 'Switches branches',
  restore: 'Overwrites files from history',
  clean: 'Deletes untracked files',
  rm: 'Removes files from the project',
  mv: 'Moves files in the project',
  clone: 'Downloads a repository',
  init: 'Creates a repository',
  stash: 'Stashes or restores changes',
  'cherry-pick': 'Applies commits',
  revert: 'Creates reverting commits',
  apply: 'Applies a patch',
  am: 'Applies patches',
  tag: 'Creates or deletes tags',
  branch: 'Creates, renames or deletes branches',
  remote: 'Changes remotes',
  config: 'Changes git settings',
  gc: 'Cleans up the repository',
  submodule: 'Changes submodules',
  worktree: 'Changes worktrees',
}

interface GitCall {
  readonly sub: string | undefined
  readonly rest: readonly string[]
  readonly hasConfigOverride: boolean
}

function splitGit(args: readonly string[]): GitCall {
  let hasConfigOverride = false
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? ''
    if (arg === '-c' || arg === '--config-env' || arg.startsWith('--config-env=')) {
      hasConfigOverride = true
    }
    if (GLOBAL_VALUE_OPTIONS.has(arg)) i += 1
    else if (!arg.startsWith('-')) return { sub: arg, rest: args.slice(i + 1), hasConfigOverride }
  }
  return { sub: undefined, rest: [], hasConfigOverride }
}

const isFlag = (arg: string): boolean => arg.startsWith('-')
const flagLetters = (rest: readonly string[]): string =>
  rest
    .filter((a) => /^-[^-]/.test(a))
    .map((a) => a.slice(1))
    .join('')
const hasLong = (rest: readonly string[], ...names: readonly string[]): boolean =>
  rest.some((a) => names.some((n) => a === `--${n}` || a.startsWith(`--${n}=`)))

const PROTECTED_BRANCH = /^(?:refs\/heads\/)?(?:main|master)$/

function pushFinding(rest: readonly string[]): Finding {
  const operands = rest.filter((a) => !isFlag(a))
  const refspecs = operands.slice(1)
  const letters = flagLetters(rest)
  const forced =
    letters.includes('f') ||
    hasLong(rest, 'force', 'force-with-lease', 'force-if-includes') ||
    refspecs.some((spec) => spec.startsWith('+'))
  const deleting = letters.includes('d') || hasLong(rest, 'delete')
  const targets = refspecs.map((spec) => spec.replace(/^\+/, '').split(':').pop() ?? '')
  const hitsMain = targets.some((target) => PROTECTED_BRANCH.test(target))
  const sweeping = hasLong(rest, 'mirror', 'all', 'prune') && forced
  if ((forced || deleting) && hitsMain) {
    return denyFinding(
      'Blocked: this force-pushes or deletes main/master, which can destroy shared history',
    )
  }
  if (hasLong(rest, 'mirror') || sweeping) {
    return denyFinding(
      'Blocked: mirroring or force-pushing every branch can destroy shared history',
    )
  }
  if (forced && refspecs.length === 0) {
    return confirmFinding('Force-pushes the current branch (check it is not main or master)', {
      network: true,
    })
  }
  return confirmFinding(
    forced ? 'Force-pushes and rewrites remote history' : (MUTATION_REASON.push ?? ''),
    {
      network: true,
    },
  )
}

const BRANCH_MUTATORS =
  /^(d|D|m|M|c|C|u|f|delete|move|copy|force|set-upstream-to|unset-upstream|edit-description)$/
const TAG_MUTATORS = /^(d|a|s|f|u|m|F|delete|annotate|sign|force|local-user|message|file)$/

function listingOnly(names: readonly string[], operands: readonly string[], mutators: RegExp) {
  if (names.some((name) => mutators.test(name))) return false
  return operands.length === 0 || names.includes('l') || names.includes('list')
}

function isListing(sub: string, rest: readonly string[]): boolean {
  const names = rest.filter(isFlag).map((a) => a.replace(/^-+/, '').split('=')[0] ?? '')
  const operands = rest.filter((a) => !isFlag(a))
  const first = operands[0] ?? ''
  if (sub === 'branch') return listingOnly(names, operands, BRANCH_MUTATORS)
  if (sub === 'tag') return listingOnly(names, operands, TAG_MUTATORS)
  if (sub === 'remote') return operands.length === 0 || first === 'show' || first === 'get-url'
  if (sub === 'stash') return first === 'list' || first === 'show'
  if (sub === 'worktree') return first === 'list'
  if (sub === 'config') return names.some((n) => /^(get|get-all|get-regexp|list|l)$/.test(n))
  return false
}

export function gitFinding(input: HandlerInput): Finding {
  const call = splitGit(input.parsed.args)
  const override = call.hasConfigOverride
    ? confirmFinding('Overrides git settings, which can make git run other programs')
    : SAFE
  const main = gitSubcommand(call)
  return mergeFindings([override, main])
}

function gitSubcommand(call: GitCall): Finding {
  const { sub, rest } = call
  if (sub === undefined) return SAFE
  if (sub === 'push') return pushFinding(rest)
  if (
    sub === 'grep' &&
    rest.some((a) => a.startsWith('-O') || a.startsWith('--open-files-in-pager'))
  ) {
    return confirmFinding('git grep would open results in another program')
  }
  const writesFile = hasLong(rest, 'output', 'output-indicator-new') && READ_ONLY.has(sub)
  if (writesFile) return confirmFinding('git writes its output to a file')
  if (READ_ONLY.has(sub) || isListing(sub, rest)) return SAFE
  const reason = MUTATION_REASON[sub] ?? `Runs git ${sub}`
  const risky = sub === 'clean' || (sub === 'reset' && hasLong(rest, 'hard')) || sub === 'restore'
  return confirmFinding(reason, {
    network: ['fetch', 'pull', 'clone'].includes(sub),
    effects: risky ? [{ kind: 'delete', paths: [], detail: 'Discards uncommitted changes' }] : [],
  })
}
