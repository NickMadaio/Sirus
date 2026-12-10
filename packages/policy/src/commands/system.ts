import { confirmFinding, denyFinding, SAFE, type Finding } from '../risk.js'
import { valueOf, type HandlerInput } from './args.js'

const ALWAYS_DENIED: Readonly<Record<string, string>> = {
  csrutil: 'changes macOS system integrity protection',
  tccutil: 'resets macOS privacy permissions',
  shutdown: 'shuts the computer down',
  reboot: 'restarts the computer',
  halt: 'halts the computer',
  poweroff: 'powers the computer off',
  init: 'changes the system run level',
  telinit: 'changes the system run level',
  fdisk: 'edits disk partitions',
  gdisk: 'edits disk partitions',
  parted: 'edits disk partitions',
  wipefs: 'erases disk signatures',
  asr: 'restores a whole disk image over a disk',
  passwd: 'changes account passwords',
  chpass: 'changes account details',
  visudo: 'edits who may run commands as root',
  cryptsetup: 'changes disk encryption',
  fdesetup: 'changes disk encryption',
  mkfs: 'formats a disk',
  newfs: 'formats a disk',
  mke2fs: 'formats a disk',
}

const ADMIN_WRAPPERS = new Set(['sudo', 'doas', 'su', 'pkexec', 'runas'])

export function isAdminCommand(name: string): boolean {
  return ADMIN_WRAPPERS.has(name)
}

export function adminFinding(sudoTier: 'deny' | 'confirm'): Finding {
  const reason = 'Runs with administrator rights'
  return sudoTier === 'deny'
    ? denyFinding(`Blocked: ${reason}, which SIRUS never does by default`)
    : confirmFinding(reason, { liftable: false })
}

/** Commands that are never run, whatever their arguments. Undefined if the name is not one. */
export function blockedByName(name: string): string | undefined {
  const exact = ALWAYS_DENIED[name]
  if (exact !== undefined) return exact
  if (/^(mkfs|newfs)[._]/.test(name) || name.startsWith('mkfs.')) return 'formats a disk'
  return undefined
}

export function namedDenyFinding(name: string): Finding | undefined {
  const reason = blockedByName(name)
  return reason === undefined ? undefined : denyFinding(`Blocked: ${name} ${reason}`)
}

export function nvramFinding({ parsed }: HandlerInput): Finding {
  const readOnly = parsed.args.every((arg) => /^-[px]+$/.test(arg))
  return readOnly ? SAFE : denyFinding('Blocked: nvram changes firmware settings')
}

export function spctlFinding({ parsed }: HandlerInput): Finding {
  if (
    parsed.args.some((arg) => /^--(master-disable|global-disable|disable|add|remove)$/.test(arg))
  ) {
    return denyFinding('Blocked: spctl would switch off or change Gatekeeper')
  }
  if (parsed.args.some((arg) => /^(--assess|-a|--status|--list)$/.test(arg))) return SAFE
  return confirmFinding('Changes Gatekeeper settings')
}

const SECURITY_DENIED =
  /^(delete-.*|remove-.*|dump-keychain|export|import|find-(generic|internet)-password|find-key|unlock-keychain|set-keychain-password|authorizationdb)$/

export function securityFinding({ parsed }: HandlerInput): Finding {
  const sub = parsed.args[0] ?? ''
  if (SECURITY_DENIED.test(sub)) {
    return denyFinding(`Blocked: security ${sub} touches or exposes the keychain`)
  }
  const revealsSecret =
    /^find-(generic|internet)-password$/.test(sub) &&
    parsed.args.some((a) => /^-[a-z]*[wg]/.test(a))
  if (revealsSecret) return denyFinding('Blocked: this prints a saved password from the keychain')
  if (/^(list-keychains|default-keychain|show-keychain-info|help|-h)$/.test(sub)) return SAFE
  return confirmFinding('Changes or reads the keychain', { sensitive: true })
}

const DISKUTIL_DENIED =
  /^(erase.*|reformat|partitiondisk|repartition.*|zerodisk|randomdisk|secureerase|resizevolume|splitpartition|mergepartitions|appleraid|corestorage|cs)$/i
const DISKUTIL_SAFE = /^(list|info|activity|listfilesystems|dump)$/i

export function diskutilFinding({ parsed }: HandlerInput): Finding {
  const sub = parsed.args[0] ?? ''
  if (DISKUTIL_DENIED.test(sub)) return denyFinding(`Blocked: diskutil ${sub} can erase a disk`)
  if (/^apfs$/i.test(sub)) {
    return /^(list|listsnapshots|listcryptousers|listusers)$/i.test(parsed.args[1] ?? '')
      ? SAFE
      : denyFinding('Blocked: diskutil apfs can delete volumes and containers')
  }
  if (DISKUTIL_SAFE.test(sub)) return SAFE
  return confirmFinding('Mounts, unmounts or ejects disks')
}

function pidArguments(args: readonly string[]): readonly string[] {
  const first = args[0]
  if (first === '-s' || first === '-n') return args.slice(2)
  return first?.startsWith('-') === true ? args.slice(1) : args
}

export function killFinding({ parsed }: HandlerInput): Finding {
  if (pidArguments(parsed.args).some((arg) => /^(-1|0|-0|1)$/.test(arg))) {
    return denyFinding('Blocked: this would stop every process or the system itself')
  }
  return confirmFinding('Stops running programs', {
    effects: [{ kind: 'process', paths: [], detail: 'Stops running programs' }],
  })
}

export function launchctlFinding({ parsed }: HandlerInput): Finding {
  const sub = parsed.args[0] ?? ''
  if (/^(reboot|halt|shutdown|userswitch)$/.test(sub)) {
    return denyFinding(`Blocked: launchctl ${sub} restarts or shuts down the computer`)
  }
  if (/^(list|print|blame|version|print-disabled|help)$/.test(sub)) return SAFE
  return confirmFinding('Starts, stops or changes background services', {
    effects: [
      { kind: 'system', paths: [], detail: 'Starts, stops or changes background services' },
    ],
  })
}

export function defaultsFinding({ parsed }: HandlerInput): Finding {
  const sub = parsed.args.find((arg) => !arg.startsWith('-')) ?? ''
  if (/^(read|read-type|domains|find|help|export)$/.test(sub)) return SAFE
  return confirmFinding('Changes app or system settings', {
    effects: [{ kind: 'system', paths: [], detail: 'Changes app or system settings' }],
  })
}

const OSASCRIPT_DENIED =
  /with administrator privileges|shut ?down|restart|log ?out|empty (the )?trash/i

export function osascriptFinding({ parsed }: HandlerInput): Finding {
  const script = [valueOf(parsed.args, '-e'), ...parsed.args].join('\n')
  if (OSASCRIPT_DENIED.test(script)) {
    return denyFinding('Blocked: this AppleScript asks for admin rights or shuts the computer down')
  }
  return confirmFinding('Runs an AppleScript, which can control other apps', {
    effects: [{ kind: 'run', paths: [], detail: 'Runs an AppleScript' }],
  })
}

export function crontabFinding({ parsed }: HandlerInput): Finding {
  return parsed.flags.has('l')
    ? SAFE
    : confirmFinding('Changes scheduled jobs', {
        effects: [{ kind: 'system', paths: [], detail: 'Changes scheduled jobs' }],
      })
}
