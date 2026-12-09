import { toSirusError } from '@sirus/contracts'
import { TRY_IT_QUESTION } from '@sirus/setup'
import type { StepContext } from './step-context.js'

/** Step 3: SearXNG, the keyless fallback, and a note that keys are coming. */
export async function searchStep(ctx: StepContext): Promise<void> {
  const found = await ctx.service.search()
  const { say, style } = ctx
  say(
    found.searxng.found
      ? style.green(`Found a SearXNG at ${found.searxng.url ?? ''}`)
      : style.dim(`No SearXNG found (looked at ${found.searxng.tried.join(', ')}).`),
  )
  const asked = await ctx.ask(
    'SearXNG address (blank looks on the usual local ports)',
    found.current.searxngUrl ?? '',
  )
  const ddgs = await ctx.confirm(
    'Use the keyless fallback when there is no SearXNG?',
    found.current.ddgs,
  )
  say(style.dim(found.fallback.note))
  try {
    const saved = await ctx.service.applySearch({ searxngUrl: asked, ddgs })
    say(
      saved.searxng.found
        ? style.green('SearXNG answers.')
        : style.dim('That address did not answer, but it is saved.'),
    )
  } catch (error) {
    say(style.yellow(toSirusError(error).message))
  }
  say(style.dim(found.keys.note))
}

/** Step 4: every account is off; X can be switched on. */
export async function accountsStep(ctx: StepContext): Promise<void> {
  const accounts = await ctx.service.accounts()
  ctx.say(ctx.style.dim(accounts.x.note))
  const on = await ctx.confirm('Include X in social search?', accounts.x.enabled)
  if (on !== accounts.x.enabled) await ctx.service.applyAccounts({ socialX: on })
  ctx.say(`X: ${on ? 'on' : 'off'}`)
  ctx.say(ctx.style.dim(accounts.reddit.note))
  ctx.say(ctx.style.dim(accounts.cloud.note))
}

/** Step 5: explain, list blocked apps, and check only when it is possible and asked for. */
export async function permissionsStep(ctx: StepContext): Promise<void> {
  const info = await ctx.service.permissions()
  const { say, style } = ctx
  say(info.explanation)
  for (const item of info.items) say(`  ${style.bold(item.name)}: ${item.why}`)
  say('')
  say(style.bold('Apps SIRUS never touches:'))
  say(`  ${[...info.blockedApps.appNames, ...info.blockedApps.bundleIds].join(', ')}`)
  say(
    `  and ${String(info.blockedApps.bundlePatterns.length)} app id patterns (password managers, wallets, banks); windows marked ${info.blockedApps.titleMarkers.join(', ')}.`,
  )
  if (!info.canCheck) {
    say(style.dim(info.checkNote))
    return
  }
  if (!(await ctx.confirm('Check which permissions are granted now?', false))) return
  const result = await ctx.service.checkPermissions()
  say(
    result.status === 'checked'
      ? `${result.note} (Accessibility: ${result.accessibility ? 'yes' : 'no'}, Screen Recording: ${result.screenRecording ? 'yes' : 'no'})`
      : result.reason,
  )
}

/** Step 6: offer the research question. Returns an exit code (0 when nothing was run). */
export async function doneStep(ctx: StepContext): Promise<number> {
  const status = await ctx.service.status()
  const question = status.tryIt.question || TRY_IT_QUESTION
  ctx.say(`Try it: ${question}`)
  if (!(await ctx.confirm('Run this question now?', false))) {
    ctx.say(ctx.style.dim(`Later: sirus chat --skill research "${question}"`))
    return 0
  }
  return ctx.runChat(question)
}
