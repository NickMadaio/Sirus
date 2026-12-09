import type { LineReader } from '../line-queue.js'
import type { CliIo } from '../io.js'
import type { Style } from '../render/style.js'

/** Questions and answers in a terminal. With `--yes` nothing is asked: every default is taken. */
export interface Prompter {
  readonly assumeYes: boolean
  readonly say: (text: string) => void
  /** A free-text answer; a blank line (or the end of input) is `fallback`. */
  readonly ask: (question: string, fallback: string) => Promise<string>
  readonly confirm: (question: string, fallback: boolean) => Promise<boolean>
  /** A numbered choice, 1-based on screen; blank is `fallback` (0-based). */
  readonly pick: (question: string, options: readonly string[], fallback: number) => Promise<number>
}

export interface PrompterDeps {
  readonly io: CliIo
  readonly lines: LineReader
  readonly style: Style
  readonly assumeYes: boolean
}

const YES = /^(y|yes)$/i
const NO = /^(n|no)$/i

export function createPrompter({ io, lines, style, assumeYes }: PrompterDeps): Prompter {
  const say = (text: string): void => {
    io.stdout(`${text}\n`)
  }
  const read = async (prompt: string): Promise<string | undefined> => {
    io.stdout(style.bold(`${prompt} › `))
    const line = await lines.read()
    if (line === undefined) io.stdout('\n')
    return line?.trim()
  }
  return {
    assumeYes,
    say,
    async ask(question, fallback) {
      if (assumeYes) return fallback
      const hint = fallback === '' ? '' : ` [${fallback}]`
      const answer = await read(`${question}${hint}`)
      return answer === undefined || answer === '' ? fallback : answer
    },
    async confirm(question, fallback) {
      if (assumeYes) return fallback
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const answer = await read(`${question} [${fallback ? 'Y/n' : 'y/N'}]`)
        if (answer === undefined || answer === '') return fallback
        if (YES.test(answer)) return true
        if (NO.test(answer)) return false
        say(style.yellow('Please answer y or n.'))
      }
      return fallback
    },
    async pick(question, options, fallback) {
      options.forEach((option, index) => {
        say(`  ${String(index + 1)}. ${option}`)
      })
      if (assumeYes) return fallback
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const answer = await read(`${question} [${String(fallback + 1)}]`)
        if (answer === undefined || answer === '') return fallback
        const chosen = Number(answer) - 1
        if (Number.isInteger(chosen) && chosen >= 0 && chosen < options.length) return chosen
        say(style.yellow(`Enter a number from 1 to ${String(options.length)}.`))
      }
      return fallback
    },
  }
}
