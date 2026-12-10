import { SirusError, type PullProgress } from '@sirus/contracts'
import { z } from 'zod'
import { mapOllamaMessage } from './ollama-errors.js'

/** One NDJSON line of `/api/pull`: a status, optionally with byte counts, or an error. */
const PullLine = z.looseObject({
  status: z.string().optional(),
  error: z.string().optional(),
  total: z.number().nonnegative().optional(),
  completed: z.number().nonnegative().optional(),
})

function parseLine(line: string): z.output<typeof PullLine> {
  let raw: unknown
  try {
    raw = JSON.parse(line)
  } catch (cause) {
    throw new SirusError('internal', 'Malformed progress line from the runtime', { cause })
  }
  const parsed = PullLine.safeParse(raw)
  if (!parsed.success) {
    throw new SirusError('internal', `Unexpected progress line: ${parsed.error.message}`)
  }
  return parsed.data
}

/** Progress for each line of a pull; a line with an `error` is thrown. Blank lines are skipped. */
export async function* pullProgress(lines: AsyncIterable<string>): AsyncGenerator<PullProgress> {
  for await (const line of lines) {
    if (line.trim() === '') continue
    const parsed = parseLine(line)
    if (parsed.error !== undefined) throw mapOllamaMessage(parsed.error)
    yield {
      status: parsed.status ?? '',
      ...(parsed.completed === undefined ? {} : { completedBytes: parsed.completed }),
      ...(parsed.total === undefined ? {} : { totalBytes: parsed.total }),
    }
  }
}
