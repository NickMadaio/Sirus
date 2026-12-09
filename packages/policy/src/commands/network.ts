import { confirmFinding, denyFinding, mergeFindings, type Finding } from '../risk.js'
import type { HandlerInput } from './args.js'
import { locateOperands, mutationFinding, readFinding } from './operands.js'

export const NETWORK_COMMANDS: ReadonlySet<string> = new Set([
  'curl',
  'wget',
  'nc',
  'ncat',
  'netcat',
  'socat',
  'telnet',
  'ssh',
  'scp',
  'sftp',
  'rsync',
  'ftp',
  'lftp',
  'aria2c',
  'http',
  'https',
  'xh',
  'openssl',
])

/** Commands that fetch code or data to stdout, so `| sh` on them runs strangers' code. */
export const FETCH_COMMANDS: ReadonlySet<string> = new Set([
  'curl',
  'wget',
  'nc',
  'ncat',
  'netcat',
  'socat',
  'telnet',
  'ssh',
  'aria2c',
  'http',
  'https',
  'xh',
  'lftp',
  'ftp',
  'sftp',
])

const URL_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i

const OUTPUT_FLAGS: Readonly<Record<string, readonly string[]>> = {
  curl: [
    '-o',
    '--output',
    '-D',
    '--dump-header',
    '-c',
    '--cookie-jar',
    '--trace',
    '--trace-ascii',
    '-T',
    '--upload-file',
  ],
  wget: ['-O', '--output-document', '-o', '--output-file', '-P', '--directory-prefix'],
}

const looksLikePath = (text: string): boolean => !URL_PATTERN.test(text) && /^[/~.$]|\//.test(text)

/** Path-like values in the arguments, including `@file` uploads and `key=@file` forms. */
function pathCandidates(args: readonly string[]): readonly string[] {
  return args
    .flatMap((arg) => [arg, arg.split('=').pop() ?? '', arg.split('@').pop() ?? ''])
    .filter((text) => text !== '' && looksLikePath(text))
}

export function networkFinding(input: HandlerInput): Finding {
  const { parsed } = input
  const candidates = pathCandidates(parsed.args)
  const reads = readFinding(locateOperands(candidates, input.ctx))
  const writes = outputTargets(parsed.name, parsed.args).map((target) =>
    mutationFinding(locateOperands([target], input.ctx), {
      kind: 'write',
      reason: 'Saves what it downloads to a file',
    }),
  )
  const base = confirmFinding('Makes a network request', {
    network: true,
    effects: [{ kind: 'network', paths: [], detail: 'Makes a network request' }],
  })
  const merged = mergeFindings([base, reads, ...writes])
  if (merged.sensitive) {
    return denyFinding(
      'Blocked: this would send credentials or other protected files over the network',
      {
        network: true,
      },
    )
  }
  return merged
}

function outputTargets(name: string, args: readonly string[]): readonly string[] {
  const targets: string[] = []
  for (const flag of OUTPUT_FLAGS[name] ?? []) {
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i] ?? ''
      const next = args[i + 1]
      if (arg === flag && next !== undefined) targets.push(next)
      else if (flag.startsWith('--') && arg.startsWith(`${flag}=`))
        targets.push(arg.slice(flag.length + 1))
    }
  }
  return targets
}

const remoteName = (url: string): string => url.split(/[?#]/)[0]?.split('/').pop() ?? ''

/** The files curl or wget would create: explicit outputs, or the URL's file name. */
export function downloadedFiles(name: string, args: readonly string[]): readonly string[] {
  const explicit = outputTargets(name, args)
  const urls = args
    .filter((arg) => URL_PATTERN.test(arg))
    .map(remoteName)
    .filter((n) => n !== '')
  if (name === 'wget') return explicit.length > 0 ? explicit : urls
  if (name === 'curl') {
    const remote = args.includes('-O') || args.includes('--remote-name')
    return [...explicit, ...(remote ? urls : [])]
  }
  return []
}
