import type { SetupBrainBody, SetupBrainFind } from '@sirus/app-api'
import { SCAN_EXPLANATION } from '@sirus/setup'
import { toSirusError } from '@sirus/contracts'
import type { StepContext } from './step-context.js'

const MAX_TRIES = 3

/** Apply a brain choice; a refusal (not empty, not a brain) is shown, and the user may try again. */
async function apply(ctx: StepContext, body: SetupBrainBody): Promise<boolean> {
  try {
    const done = await ctx.service.applyBrain(body)
    ctx.say(ctx.style.green(`Brain ready at ${done.brain.path}`))
    for (const note of done.notes) ctx.say(ctx.style.dim(note))
    return true
  } catch (error) {
    const failure = toSirusError(error)
    ctx.say(ctx.style.yellow(failure.message))
    const needsYes = failure.details?.needsConfirm === 'empty-folder'
    if (needsYes && !ctx.assumeYes && (await ctx.confirm('Use this folder anyway?', false))) {
      return apply(ctx, { ...body, confirmEmpty: true })
    }
    return false
  }
}

async function useBrain(
  ctx: StepContext,
  chosen: SetupBrainFind['candidates'][number],
): Promise<boolean> {
  // An unmarked folder is adopted (a marker is written, the notes are not touched).
  return apply(ctx, { action: chosen.kind === 'folder' ? 'adopt' : 'locate', path: chosen.path })
}

async function chooseOne(ctx: StepContext, find: SetupBrainFind): Promise<boolean> {
  ctx.say('SIRUS found more than one possible brain. The ones you do not pick are left alone.')
  if (ctx.assumeYes) {
    ctx.say(ctx.style.yellow('Not choosing for you. Run "sirus setup --step brain" to pick one.'))
    return false
  }
  const labels = [
    ...find.candidates.map((c) => `${c.name}: ${c.path} (${String(c.noteCount)} notes)`),
    'None of these',
  ]
  const index = await ctx.pick('Which one?', labels, 0)
  const chosen = find.candidates[index]
  return chosen === undefined ? false : useBrain(ctx, chosen)
}

const MODES: readonly { readonly action: SetupBrainBody['action']; readonly label: string }[] = [
  { action: 'create', label: 'Create a new brain' },
  { action: 'adopt', label: 'Use a folder of notes I already have' },
  { action: 'locate', label: 'Point to a brain SIRUS did not find' },
  { action: 'create', label: 'Skip for now' },
]

const NEEDS_YOU = 'No brain was created. Run "sirus setup --step brain" to choose or create one.'

async function pickAndApply(ctx: StepContext, find: SetupBrainFind): Promise<boolean> {
  if (ctx.assumeYes) {
    ctx.say(ctx.style.dim(NEEDS_YOU))
    return false
  }
  for (let attempt = 0; attempt < MAX_TRIES; attempt += 1) {
    const index = await ctx.pick(
      'What would you like to do?',
      MODES.map((m) => m.label),
      0,
    )
    const mode = MODES[index]
    if (mode === undefined || index === MODES.length - 1) return false
    if (find.syncNote !== undefined && mode.action === 'create')
      ctx.say(ctx.style.dim(find.syncNote))
    const path = await ctx.ask('Folder', find.defaultPath)
    if (await apply(ctx, { action: mode.action, path })) return true
  }
  return false
}

async function scanFirst(ctx: StepContext, find: SetupBrainFind): Promise<SetupBrainFind> {
  if (find.scanned || ctx.assumeYes) return find
  ctx.say(ctx.style.dim(SCAN_EXPLANATION))
  return (await ctx.confirm('Look in Documents for a brain?', false))
    ? ctx.service.brain(true)
    : find
}

/** Step 2: find, create, adopt or locate the brain. Returns whether one is set up. */
export async function brainStep(ctx: StepContext): Promise<boolean> {
  let find = await ctx.service.brain(false)
  if (find.status === 'none') find = await scanFirst(ctx, find)
  ctx.say(ctx.style.dim(find.reason))
  if (find.status === 'found' && find.brain !== undefined) {
    ctx.say(`Found a brain at ${find.brain.path}`)
    if (await ctx.confirm('Use it?', true))
      return apply(ctx, { action: 'locate', path: find.brain.path })
    return pickAndApply(ctx, find)
  }
  if (find.status === 'choose') return chooseOne(ctx, find)
  if (find.status === 'unavailable') {
    ctx.say(
      ctx.style.yellow(
        `The saved brain at ${find.unavailablePath ?? '(unknown)'} is unavailable (a drive may be unplugged). SIRUS will not create a new brain over it.`,
      ),
    )
    return false
  }
  return pickAndApply(ctx, find)
}
