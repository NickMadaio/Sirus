export function keepAliveSeconds(value: unknown): number | undefined
export function originAllowed(url: string, allowedOrigins: ReadonlySet<string>): boolean
export function chatProblem(
  body: Record<string, unknown> & { options?: { num_ctx?: unknown } },
  expected: { model: string; ctx: number; remainingSeconds: number },
): string | undefined
