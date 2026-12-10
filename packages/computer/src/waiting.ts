import type { ToolContext } from '@sirus/contracts'

/** Waits for the user while the tool's timeout clock is stopped, so a slow answer is no failure. */
export async function whileAsking<T>(
  ctx: Pick<ToolContext, 'pauseTimeout'>,
  wait: () => Promise<T>,
): Promise<T> {
  const resume = ctx.pauseTimeout?.()
  try {
    return await wait()
  } finally {
    resume?.()
  }
}
