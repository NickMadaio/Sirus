import { confirmFinding, SAFE, type Finding } from '../risk.js'
import type { HandlerInput } from './args.js'

/** Package managers and build tools, with the sub-commands that only look at things. */
const READ_ONLY_SUBCOMMANDS: Readonly<Record<string, ReadonlySet<string>>> = {
  npm: new Set([
    'ls',
    'list',
    'll',
    'la',
    'view',
    'info',
    'outdated',
    'explain',
    'why',
    'root',
    'bin',
    'prefix',
    'help',
    'version',
    'config',
    'pack',
  ]),
  pnpm: new Set([
    'ls',
    'list',
    'll',
    'why',
    'outdated',
    'root',
    'bin',
    'help',
    'version',
    'config',
  ]),
  yarn: new Set(['list', 'info', 'why', 'outdated', 'help', 'version', 'config']),
  bun: new Set(['pm', 'help', 'version']),
  pip: new Set(['list', 'show', 'freeze', 'check', 'help', 'config', 'debug']),
  pip3: new Set(['list', 'show', 'freeze', 'check', 'help', 'config', 'debug']),
  uv: new Set(['version', 'help', 'tree']),
  poetry: new Set(['show', 'check', 'about', 'help', 'version']),
  cargo: new Set(['tree', 'metadata', 'version', 'help', 'locate-project', 'pkgid']),
  gem: new Set(['list', 'help', 'environment', 'which', 'contents']),
  go: new Set(['version', 'env', 'list', 'help']),
  brew: new Set([
    'list',
    'ls',
    'info',
    'deps',
    'uses',
    'leaves',
    'outdated',
    'config',
    'doctor',
    'help',
    'search',
    '--prefix',
    '--version',
    '--cellar',
    '--repository',
  ]),
}

const INSTALLERS = new Set([
  'npm',
  'pnpm',
  'yarn',
  'bun',
  'pip',
  'pip3',
  'pipx',
  'uv',
  'poetry',
  'cargo',
  'gem',
  'go',
  'brew',
  'apt',
  'apt-get',
  'port',
  'conda',
  'mamba',
  'composer',
  'bundle',
  'mix',
  'nuget',
  'dotnet',
])

const VERSION_FLAGS = new Set(['--version', '-v', '-V', 'version', '--help', '-h', 'help'])
const SCRIPT_WORDS = /^(run|exec|test|start|build)$/

export function isPackageTool(name: string): boolean {
  return INSTALLERS.has(name)
}

export function packageFinding(input: HandlerInput): Finding {
  const { parsed } = input
  const sub = parsed.args.find((arg) => !arg.startsWith('-') || VERSION_FLAGS.has(arg)) ?? ''
  if (parsed.args.length === 0 || (VERSION_FLAGS.has(sub) && parsed.args.length === 1)) return SAFE
  if (
    READ_ONLY_SUBCOMMANDS[parsed.name]?.has(sub) === true &&
    !/^(set|delete|edit)$/.test(parsed.args[1] ?? '')
  ) {
    return SAFE
  }
  if (SCRIPT_WORDS.test(sub)) {
    return confirmFinding('Runs a project script, which can do anything the project defines', {
      effects: [{ kind: 'run', paths: [], detail: 'Runs a project script' }],
    })
  }
  return confirmFinding('Installs, removes or updates packages', {
    network: true,
    effects: [{ kind: 'install', paths: [], detail: 'Installs, removes or updates packages' }],
  })
}

const NO_CODE_FLAGS = new Set(['--version', '-V', '-v', '--help', '-h', '-version'])
const INTERPRETERS = new Set([
  'python',
  'python2',
  'python3',
  'node',
  'deno',
  'bun',
  'ruby',
  'perl',
  'php',
  'lua',
  'rscript',
  'osascript',
  'swift',
  'tclsh',
  'java',
  'npx',
  'bunx',
  'uvx',
  'pipx',
  'jshell',
  'julia',
  'elixir',
])

export function isInterpreter(name: string): boolean {
  return INTERPRETERS.has(name) || /^python[\d.]+$/.test(name)
}

export function interpreterFinding(input: HandlerInput): Finding {
  const { parsed } = input
  if (parsed.args.length === 1 && NO_CODE_FLAGS.has(parsed.args[0] ?? '')) return SAFE
  return confirmFinding('Runs a program or script that SIRUS cannot inspect', {
    effects: [{ kind: 'run', paths: [], detail: 'Runs a program or script SIRUS cannot inspect' }],
  })
}
