import { confirmFinding, mergeFindings, SAFE, type Finding } from '../risk.js'
import { hasAny, type HandlerInput } from './args.js'
import { recursiveReadFinding } from './files.js'
import { locateOperands, readFinding, unresolvedFinding } from './operands.js'

/** Commands that only look at things. Options that write or run code are checked in `safeFinding`. */
export const READ_ONLY_COMMANDS: ReadonlySet<string> = new Set([
  'ls',
  'cat',
  'head',
  'tail',
  'wc',
  'grep',
  'egrep',
  'fgrep',
  'rg',
  'ag',
  'ack',
  'fd',
  'pwd',
  'echo',
  'printf',
  'which',
  'whereis',
  'where',
  'type',
  'hash',
  'stat',
  'file',
  'du',
  'df',
  'tree',
  'diff',
  'cmp',
  'comm',
  'sort',
  'uniq',
  'cut',
  'tr',
  'paste',
  'column',
  'fold',
  'nl',
  'rev',
  'tac',
  'expand',
  'unexpand',
  'basename',
  'dirname',
  'realpath',
  'readlink',
  'date',
  'cal',
  'uname',
  'whoami',
  'id',
  'groups',
  'hostname',
  'uptime',
  'ps',
  'pgrep',
  'lsof',
  'sw_vers',
  'system_profiler',
  'sysctl',
  'printenv',
  'env',
  'locale',
  'seq',
  'shasum',
  'md5',
  'md5sum',
  'sha1sum',
  'sha256sum',
  'cksum',
  'od',
  'hexdump',
  'strings',
  'xxd',
  'base64',
  'jq',
  'yq',
  'mdls',
  'mdfind',
  'plutil',
  'man',
  'true',
  'false',
  ':',
  'test',
  '[',
  '[[',
  'sleep',
  'yes',
  'nproc',
  'getconf',
  'tty',
  'zcat',
  'gzcat',
  'bzcat',
  'xzcat',
  'history',
  'pbpaste',
  'awk',
  'gawk',
  'sed',
  'tar',
  'unzip',
  'zipinfo',
  'gunzip',
  'gzip',
  'bunzip2',
  'bzip2',
  'xz',
  'unxz',
])

/** Shell builtins that change only the shell's own state. */
export const SHELL_STATE_COMMANDS: ReadonlySet<string> = new Set([
  'cd',
  'pushd',
  'popd',
  'export',
  'unset',
  'set',
  'declare',
  'typeset',
  'local',
  'readonly',
  'exit',
  'return',
  'break',
  'continue',
  'shift',
  'wait',
  'read',
  'jobs',
  'umask',
  'let',
])

/** Reading these shows secrets (so piping them to the network is blocked). */
export const SECRET_SOURCES: ReadonlySet<string> = new Set([
  'env',
  'printenv',
  'history',
  'pbpaste',
  'set',
])

/** Commands whose operands are not files, or whose first operand is a pattern or program. */
const NO_FILE_OPERANDS = new Set([
  'echo',
  'printf',
  'test',
  '[',
  '[[',
  'seq',
  'sleep',
  'date',
  'basename',
  'dirname',
  'true',
  'false',
  ':',
  'yes',
  'hostname',
  'id',
  'groups',
  'ps',
  'pgrep',
  'locale',
  'uname',
  'whoami',
  'history',
  'env',
  'printenv',
  'type',
  'which',
  'whereis',
  'where',
  'hash',
  'man',
  'getconf',
  'nproc',
  'tty',
  'sysctl',
])
const PATTERN_FIRST = new Set([
  'grep',
  'egrep',
  'fgrep',
  'rg',
  'ag',
  'ack',
  'awk',
  'gawk',
  'sed',
  'jq',
  'yq',
])

function fileOperands({ parsed }: HandlerInput): readonly string[] {
  if (NO_FILE_OPERANDS.has(parsed.name)) return []
  const hasOwnPattern = hasAny(parsed, 'e', 'f', 'regexp', 'file', 'expression')
  return PATTERN_FIRST.has(parsed.name) && !hasOwnPattern
    ? parsed.operands.slice(1)
    : parsed.operands
}

const RECURSIVE_READERS = new Set(['rg', 'ag', 'ack', 'tree', 'du', 'fd', 'find'])
const AWK_RISKY = /system\s*\(|getline|\|\s*"|print[^;}]*[>|]|printf[^;}]*[>|]/

function execOptionFinding({ parsed }: HandlerInput): Finding {
  const { name, args } = parsed
  const risky =
    (name === 'fd' && hasAny(parsed, 'x', 'X', 'exec', 'exec-batch')) ||
    (name === 'rg' && args.some((arg) => /^--(pre|hostname-bin)(=|$)/.test(arg))) ||
    (name === 'man' &&
      (hasAny(parsed, 'P', 'pager') || args.some((a) => a.startsWith('--pager')))) ||
    (name === 'sort' && args.some((arg) => /^(-o|--output|--compress-program)/.test(arg))) ||
    (name === 'date' && hasAny(parsed, 's', 'set')) ||
    (name === 'yq' && hasAny(parsed, 'i', 'inplace')) ||
    (name === 'tree' && hasAny(parsed, 'o')) ||
    (name === 'base64' && hasAny(parsed, 'o', 'output')) ||
    (name === 'sysctl' && hasAny(parsed, 'w')) ||
    (name === 'plutil' && !hasAny(parsed, 'p', 'lint', 'type', 'help')) ||
    (name === 'xxd' && hasAny(parsed, 'r') && parsed.operands.length > 1) ||
    (name === 'uniq' && parsed.operands.length > 1) ||
    (['gzip', 'gunzip', 'bzip2', 'bunzip2', 'xz', 'unxz'].includes(name) &&
      !hasAny(parsed, 'c', 'stdout', 'l', 'list', 't', 'test'))
  return risky
    ? confirmFinding(`Uses an option of ${name} that writes files or runs programs`)
    : SAFE
}

function awkFinding({ parsed }: HandlerInput): Finding {
  const external = hasAny(parsed, 'f', 'file', 'i', 'include', 'E', 'exec')
  return external || AWK_RISKY.test(parsed.args.join('\n'))
    ? confirmFinding('The awk program can run commands or write files')
    : SAFE
}

function tarFinding(input: HandlerInput): Finding {
  const { parsed } = input
  const first = parsed.operands[0] ?? ''
  const oldStyle =
    /^[a-zA-Z]+$/.test(first) && !parsed.args.some((arg) => arg.startsWith('-')) ? first : ''
  const letters = new Set([...parsed.flags, ...Array.from(oldStyle)])
  const runsPrograms = parsed.args.some((arg) =>
    /^--(checkpoint-action|to-command|use-compress-program|info-script|new-volume-script|rsh-command)/.test(
      arg,
    ),
  )
  if (runsPrograms || hasAny(parsed, 'I')) return confirmFinding('tar can run another program here')
  const writes = [
    'c',
    'x',
    'r',
    'u',
    'create',
    'extract',
    'get',
    'append',
    'update',
    'delete',
  ].some((f) => letters.has(f))
  if (writes) return confirmFinding('Creates or unpacks an archive, which writes files')
  return SAFE
}

function unzipFinding({ parsed }: HandlerInput): Finding {
  return hasAny(parsed, 'l', 'p', 't', 'v', 'Z')
    ? SAFE
    : confirmFinding('Unpacks an archive, which writes files')
}

function specialFinding(input: HandlerInput): Finding | undefined {
  if (input.parsed.name === 'awk' || input.parsed.name === 'gawk') return awkFinding(input)
  if (input.parsed.name === 'tar') return tarFinding(input)
  if (input.parsed.name === 'unzip') return unzipFinding(input)
  return undefined
}

/** A command from the read-only table: still checks protected paths and risky options. */
export function safeFinding(input: HandlerInput): Finding {
  const special = specialFinding(input)
  const { parsed, ctx } = input
  const readings = locateOperands(fileOperands(input), ctx)
  const implicit =
    parsed.implicit && !NO_FILE_OPERANDS.has(parsed.name)
      ? confirmFinding(`Reads files that another command chooses (${parsed.name})`)
      : SAFE
  const recursive = RECURSIVE_READERS.has(parsed.name) || hasAny(parsed, 'r', 'R', 'recursive')
  return mergeFindings([
    special ?? execOptionFinding(input),
    readFinding(readings),
    unresolvedFinding(readings),
    implicit,
    recursive ? recursiveReadFinding(readings) : SAFE,
    SECRET_SOURCES.has(parsed.name) ? { ...SAFE, sensitive: true } : SAFE,
  ])
}
