import type { Located } from '../paths.js'
import { confirmFinding, denyFinding, mergeFindings, SAFE, type Finding } from '../risk.js'
import { hasAny, valueOf, type HandlerInput } from './args.js'
import { locateOperands, mutationFinding, readFinding, unresolvedFinding } from './operands.js'

const catastrophe = (located: Located): string =>
  `Blocked: this would wipe out ${located.lexical}, which is too broad to delete safely (it covers your home folder, this project or the system)`

function firstCatastrophic(input: HandlerInput, readings: readonly (readonly Located[])[]) {
  return readings.flat().find((located) => input.ctx.paths.isCatastrophic(located, input.ctx.cwd))
}

/** rm, rmdir, unlink, shred: deny wiping the machine or a protected place, otherwise ask. */
export function removeFinding(input: HandlerInput): Finding {
  const { parsed } = input
  if (parsed.operands.length === 0) {
    return confirmFinding('Deletes files chosen by another command', {
      effects: [{ kind: 'delete', paths: [], detail: 'Deletes files chosen by another command' }],
    })
  }
  const readings = locateOperands(parsed.operands, input.ctx)
  const bad = firstCatastrophic(input, readings)
  if (bad) return denyFinding(catastrophe(bad))
  const recursive = hasAny(parsed, 'r', 'R', 'recursive')
  return mutationFinding(readings, { kind: 'delete', recursive, reason: 'Deletes files' })
}

export function moveFinding(input: HandlerInput): Finding {
  const { dest, sources } = destinationOf(input)
  const readings = locateOperands([...sources, ...dest], input.ctx)
  const bad = firstCatastrophic(input, locateOperands(sources, input.ctx))
  if (bad) return denyFinding(catastrophe(bad))
  return mutationFinding(readings, { kind: 'move', reason: 'Moves or renames files' })
}

/** The destination of cp/ln/install: `-t dir`, or the last operand. */
function destinationOf(input: HandlerInput): { dest: string[]; sources: string[] } {
  const target = valueOf(input.parsed.args, '-t', '--target-directory')
  const operands = [...input.parsed.operands]
  if (target !== undefined) {
    const index = operands.indexOf(target)
    if (index >= 0) operands.splice(index, 1)
    return { dest: [target], sources: operands }
  }
  const last = operands.pop()
  return { dest: last === undefined ? [] : [last], sources: operands }
}

export function copyFinding(input: HandlerInput): Finding {
  const { dest, sources } = destinationOf(input)
  const reads = readFinding(locateOperands(sources, input.ctx))
  const writes = mutationFinding(locateOperands(dest, input.ctx), {
    kind: 'copy',
    reason: 'Copies files (may overwrite)',
  })
  return mergeFindings([reads, writes])
}

export function createFinding(input: HandlerInput): Finding {
  const readings = locateOperands(input.parsed.operands, input.ctx)
  return mutationFinding(readings, { kind: 'write', reason: 'Creates or changes files' })
}

/** chmod, chown, chgrp: the first operand is the mode or owner, the rest are paths. */
export function permissionFinding(input: HandlerInput): Finding {
  const { parsed } = input
  const skip = valueOf(parsed.args, '--reference') === undefined ? 1 : 0
  const readings = locateOperands(parsed.operands.slice(skip), input.ctx)
  const recursive = hasAny(parsed, 'R', 'recursive')
  const bad = recursive
    ? readings.flat().find((l) => input.ctx.paths.isCatastrophic(l, input.ctx.cwd, false))
    : undefined
  if (bad) return denyFinding(catastrophe(bad))
  return mutationFinding(readings, {
    kind: 'permissions',
    recursive,
    reason: 'Changes permissions or ownership',
  })
}

export function teeFinding(input: HandlerInput): Finding {
  const files = input.parsed.operands.filter((operand) => operand !== '/dev/null')
  if (files.length === 0) return SAFE
  return mutationFinding(locateOperands(files, input.ctx), {
    kind: 'write',
    reason: 'Writes output to files',
  })
}

const SED_RISKY = /(^|[;{}\n/\d$])\s*[weWE](\s|$)|s(.).*\3.*\3[a-zA-Z0-9]*[we]/

export function sedFinding(input: HandlerInput): Finding {
  const { parsed } = input
  const inPlace = hasAny(parsed, 'i', 'in-place')
  const hasScriptFlag = hasAny(parsed, 'e', 'f', 'expression', 'file')
  const script = hasScriptFlag ? undefined : parsed.operands[0]
  const files = hasScriptFlag ? parsed.operands : parsed.operands.slice(1)
  if (inPlace) {
    return mutationFinding(locateOperands(files, input.ctx), {
      kind: 'write',
      reason: 'Edits files in place',
    })
  }
  const text = [script ?? '', ...parsed.args.filter((arg) => !arg.startsWith('-'))].join('\n')
  if (hasAny(parsed, 'f', 'file') || SED_RISKY.test(text)) {
    return confirmFinding('The sed script can write files or run commands')
  }
  return readFinding(locateOperands(files, input.ctx))
}

export function ddFinding(input: HandlerInput): Finding {
  const target = input.parsed.args.find((arg) => arg.startsWith('of='))?.slice(3)
  if (target === undefined) return confirmFinding('Copies raw data')
  if (/^\/dev\/(null|zero|stdout|stderr|tty)$/.test(target))
    return confirmFinding('Copies raw data')
  if (target.startsWith('/dev/')) {
    return denyFinding(`Blocked: dd would write straight to a device (${target})`)
  }
  return mutationFinding(locateOperands([target], input.ctx), {
    kind: 'write',
    reason: 'Copies raw data over a file',
  })
}

function findStartingPoints(args: readonly string[]): readonly string[] {
  const end = args.findIndex((arg) => /^[-(!]/.test(arg))
  const points = end < 0 ? args : args.slice(0, end)
  return points.length === 0 ? ['.'] : points
}

const FIND_WRITERS = new Set(['-fprint', '-fprint0', '-fprintf', '-fls'])

export function findFinding(input: HandlerInput): Finding {
  const { args } = input.parsed
  const readings = locateOperands(findStartingPoints(args), input.ctx)
  const bad = readings.flat().find((l) => input.ctx.paths.isCatastrophic(l, input.ctx.cwd, false))
  const parts: Finding[] = [readFinding(readings), recursiveReadFinding(readings)]
  if (args.includes('-delete')) {
    if (bad) return denyFinding(`${catastrophe(bad)} (find -delete)`)
    parts.push(
      mutationFinding(readings, { kind: 'delete', recursive: true, reason: 'Deletes every match' }),
    )
  }
  if (args.some((arg) => FIND_WRITERS.has(arg))) {
    parts.push(confirmFinding('find writes its results to a file'))
  }
  const execIndex = args.findIndex((arg) => /^-(exec|execdir|ok|okdir)$/.test(arg))
  if (execIndex >= 0) {
    const inner = (args[execIndex + 1] ?? '').split('/').pop() ?? ''
    const destructive = /^(rm|rmdir|shred|srm|mv|chmod|chown|chgrp|dd|truncate)$/.test(inner)
    if (destructive && bad) return denyFinding(`${catastrophe(bad)} (find -exec ${inner})`)
    parts.push(confirmFinding('Runs a command on every match'))
  }
  parts.push(unresolvedFinding(readings))
  return mergeFindings(parts)
}

/** Searching a folder that holds protected places (`/`, the home folder) reaches into them. */
export function recursiveReadFinding(readings: readonly (readonly Located[])[]): Finding {
  const reaching = readings.flat().find((located) => located.containsSecret && !located.secret)
  return reaching
    ? confirmFinding(`Searches through ${reaching.lexical}, which holds protected places`, {
        sensitive: true,
      })
    : SAFE
}
