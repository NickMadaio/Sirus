import { displayText, expandWord } from '../expand.js'
import { ENV_ASSIGNMENT, SHELLS, isWrapperName } from '../shell/wrappers.js'
import type { EnvAssign, SimpleCommand } from '../shell/types.js'
import {
  confirmFinding,
  denyFinding,
  mergeFindings,
  SAFE,
  type Finding,
  type Part,
} from '../risk.js'
import { parseArgs, type CommandContext, type HandlerInput } from './args.js'
import {
  copyFinding,
  createFinding,
  ddFinding,
  findFinding,
  moveFinding,
  permissionFinding,
  removeFinding,
  sedFinding,
  teeFinding,
} from './files.js'
import { gitFinding } from './git.js'
import { NETWORK_COMMANDS, networkFinding } from './network.js'
import { interpreterFinding, isInterpreter, isPackageTool, packageFinding } from './packages.js'
import { redirectFinding } from './redirects.js'
import { READ_ONLY_COMMANDS, SHELL_STATE_COMMANDS, safeFinding } from './safe.js'
import {
  adminFinding,
  crontabFinding,
  defaultsFinding,
  diskutilFinding,
  isAdminCommand,
  killFinding,
  launchctlFinding,
  namedDenyFinding,
  nvramFinding,
  osascriptFinding,
  securityFinding,
  spctlFinding,
} from './system.js'

type Handler = (input: HandlerInput) => Finding

const HANDLERS: Readonly<Record<string, Handler>> = {
  rm: removeFinding,
  rmdir: removeFinding,
  unlink: removeFinding,
  shred: removeFinding,
  srm: removeFinding,
  mv: moveFinding,
  cp: copyFinding,
  ln: copyFinding,
  install: copyFinding,
  mkdir: createFinding,
  touch: createFinding,
  truncate: createFinding,
  chflags: createFinding,
  xattr: createFinding,
  chmod: permissionFinding,
  chown: permissionFinding,
  chgrp: permissionFinding,
  tee: teeFinding,
  sed: sedFinding,
  dd: ddFinding,
  find: findFinding,
  git: gitFinding,
  nvram: nvramFinding,
  spctl: spctlFinding,
  security: securityFinding,
  diskutil: diskutilFinding,
  kill: killFinding,
  killall: killFinding,
  pkill: killFinding,
  launchctl: launchctlFinding,
  defaults: defaultsFinding,
  osascript: osascriptFinding,
  crontab: crontabFinding,
}

const DANGEROUS_ENV =
  /^(LD_.*|DYLD_.*|PATH|BASH_ENV|ENV|PROMPT_COMMAND|IFS|SHELLOPTS|PS4|NODE_OPTIONS|PERL5OPT|RUBYOPT|PYTHONSTARTUP|PYTHONPATH|GIT_SSH_COMMAND|GIT_EXTERNAL_DIFF|GIT_PAGER|GIT_ASKPASS|SSH_ASKPASS|GIT_CONFIG.*|PAGER|EDITOR|VISUAL|HOME)$/

const READ_ONLY_DEVICE_TOOLS = new Set([
  'cat',
  'head',
  'tail',
  'xxd',
  'hexdump',
  'od',
  'strings',
  'ls',
  'stat',
  'file',
  'df',
  'diskutil',
])
const RAW_DEVICE = /^\/dev\/(r?disk\d|sd[a-z]|hd[a-z]|nvme|mmcblk|vd[a-z]|xvd[a-z]|md\d|loop\d|dm-)/

function envFinding(env: readonly EnvAssign[]): Finding {
  const risky = env.find((assign) => DANGEROUS_ENV.test(assign.name))
  return risky
    ? confirmFinding(`Sets ${risky.name}, which can change how programs behave or what they run`, {
        liftable: false,
      })
    : SAFE
}

const ASSIGNING = new Set(['export', 'declare', 'typeset', 'local', 'readonly'])

/** `export PATH=...` is as risky as `PATH=... cmd`, and lasts longer. */
function exportedEnvFinding(command: SimpleCommand): Finding {
  const head = command.argv[0]?.text ?? ''
  if (!ASSIGNING.has(head)) return SAFE
  const assigns = command.argv.slice(1).flatMap((word) => {
    const match = /^([A-Za-z_]\w*)=/.exec(word.text)
    return match ? [{ name: match[1] ?? '', value: word }] : []
  })
  return envFinding(assigns)
}

function adminWrapperFinding(command: SimpleCommand, ctx: CommandContext): Finding {
  const used = command.wrappers.some((wrapper) => isAdminCommand(wrapper))
  return used ? adminFinding(ctx.sudoTier) : SAFE
}

function rawDeviceFinding({ parsed }: HandlerInput): Finding {
  const touched = parsed.args
    .map((arg) => arg.split('=').pop() ?? '')
    .find((arg) => RAW_DEVICE.test(arg))
  if (touched === undefined) return SAFE
  return READ_ONLY_DEVICE_TOOLS.has(parsed.name)
    ? confirmFinding(`Reads a raw disk device (${touched})`, { sensitive: true })
    : denyFinding(`Blocked: ${parsed.name} on a raw disk device (${touched}) could destroy data`)
}

function wrapperWithoutCommand(input: HandlerInput): Finding | undefined {
  const { parsed } = input
  if (!isWrapperName(parsed.name)) return undefined
  if (parsed.name === 'env' && parsed.operands.length === 0) return { ...SAFE, sensitive: true }
  if (parsed.name === 'command' && /^(v|V)/.test([...parsed.flags].join(''))) return SAFE
  return confirmFinding(`${parsed.name} runs another command that SIRUS cannot see here`, {
    liftable: false,
  })
}

/** A wrapper reached through a computed name (`$a rm -rf /`) was never unwrapped, so its command is unseen. */
function computedWrapperFinding({ parsed }: HandlerInput): Finding | undefined {
  if (!isWrapperName(parsed.name)) return undefined
  if (parsed.name === 'command' && (parsed.flags.has('v') || parsed.flags.has('V')))
    return undefined
  const operands = parsed.operands.filter((operand) => !ENV_ASSIGNMENT.test(operand))
  if (operands.length === 0) return undefined
  return confirmFinding(`${parsed.name} runs another command that SIRUS cannot see here`, {
    liftable: false,
  })
}

function byName(input: HandlerInput): Finding {
  const { parsed } = input
  const name = parsed.name
  const denied = namedDenyFinding(name)
  if (denied) return denied
  if (isAdminCommand(name)) return adminFinding(input.ctx.sudoTier)
  const wrapped = computedWrapperFinding(input)
  if (wrapped) return wrapped
  const handler = HANDLERS[name]
  if (handler) return handler(input)
  if (NETWORK_COMMANDS.has(name)) return networkFinding(input)
  if (isPackageTool(name)) return packageFinding(input)
  if (SHELLS.has(name)) return shellScriptFinding()
  if (isInterpreter(name)) return interpreterFinding(input)
  if (name === 'source' || name === '.') return shellScriptFinding()
  if (name === 'eval') return confirmFinding('Runs text built at run time', { liftable: false })
  if (READ_ONLY_COMMANDS.has(name)) return safeFinding(input)
  if (SHELL_STATE_COMMANDS.has(name)) return SAFE
  return (
    wrapperWithoutCommand(input) ??
    confirmFinding(`Runs ${name || 'a program'}, which is not on the known-safe list`)
  )
}

function shellScriptFinding(): Finding {
  return confirmFinding('Runs a shell script or text that SIRUS cannot inspect', {
    effects: [{ kind: 'run', paths: [], detail: 'Runs a script SIRUS cannot inspect' }],
  })
}

/** Environment for one command: the running environment plus its own `FOO=1` prefixes. */
function overlay(base: CommandContext, command: SimpleCommand): CommandContext {
  const own = command.env.filter((assign) => !assign.value.dynamic)
  if (own.length === 0) return base
  const env = { ...base.env, ...Object.fromEntries(own.map((a) => [a.name, a.value.text])) }
  return { ...base, env }
}

/** Classify one simple command: its name, arguments, redirects, env prefixes and wrappers. */
export function classifyCommand(command: SimpleCommand, baseCtx: CommandContext): Part {
  const ctx = overlay(baseCtx, command)
  const text = displayText(command.argv.map((word) => word.text).join(' '))
  const head = command.argv[0]
  const parsed = parseArgs(command, ctx.env)
  const input: HandlerInput = { cmd: command, parsed, ctx }
  const headReading = head ? expandWord(head, ctx.env) : undefined
  const computedName =
    headReading !== undefined && (head?.dynamic === true || headReading.unresolved)
  const named: Finding = !head
    ? SAFE
    : computedName
      ? confirmFinding('The command to run is computed, so SIRUS cannot tell what it does', {
          liftable: false,
        })
      : byName(input)
  const merged = mergeFindings([
    adminWrapperFinding(command, ctx),
    envFinding(command.env),
    exportedEnvFinding(command),
    redirectFinding(command.redirects, ctx),
    named,
    head && !computedName ? rawDeviceFinding(input) : SAFE,
  ])
  const finding =
    merged.network && merged.sensitive && merged.tier !== 'deny'
      ? mergeFindings([
          merged,
          denyFinding('Blocked: this would send secrets or protected files over the network'),
        ])
      : merged
  const paths = finding.effects.flatMap((effect) => effect.paths.map((p) => p.path))
  return { ...finding, text, paths }
}
