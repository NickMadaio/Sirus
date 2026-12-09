import { ask, type ProbeContext } from '../chat-outcome.js'
import { FAKE_TOOLS, pickTools } from '../fake-tools.js'
import { validateArgs } from '../validate-args.js'
import { result, round, user } from './helpers.js'

type Check = (value: unknown) => boolean

interface Case {
  readonly prompt: string
  readonly expect: Readonly<Record<string, Check>>
}

const matches =
  (re: RegExp): Check =>
  (v) =>
    typeof v === 'string' && re.test(v)
const equals =
  (want: unknown): Check =>
  (v) =>
    v === want
const listOf =
  (test: (n: number) => boolean): Check =>
  (v) =>
    Array.isArray(v) && test(v.length)

const CASES: readonly Case[] = [
  {
    prompt:
      "Book a table at Luigi's for 4 people, outdoors please, at a booth. One guest is vegetarian and one is gluten-free.",
    expect: {
      restaurant: matches(/luigi/i),
      party_size: equals(4),
      outdoor: equals(true),
      seating: equals('booth'),
      dietary: listOf((n) => n >= 2),
    },
  },
  {
    prompt: 'Reserve Sushi Go for 2 people, inside, at the bar. No dietary needs.',
    expect: {
      restaurant: matches(/sushi/i),
      party_size: equals(2),
      outdoor: equals(false),
      seating: equals('bar'),
      dietary: listOf((n) => n === 0),
    },
  },
]

/** T3: a tool with integer, boolean, enum and array arguments; types must be exact, not coerced. */
export async function runT3(ctx: ProbeContext) {
  const tools = pickTools('book_table')
  let right = 0
  let total = 0
  let typesOk = true
  const problems: string[] = []
  for (const testCase of CASES) {
    const out = await ask(ctx, { messages: [user(testCase.prompt)], tools, think: false })
    const call = out.calls[0]
    const args = call?.arguments ?? {}
    const issues =
      call?.name === 'book_table'
        ? validateArgs(FAKE_TOOLS.book_table.parameters, args)
        : ['no book_table call']
    typesOk = typesOk && issues.length === 0
    problems.push(...issues)
    for (const [field, check] of Object.entries(testCase.expect)) {
      total += 1
      if (check(args[field])) right += 1
    }
  }
  const argAccuracy = round(right / total)
  return result('T3', 'typed arguments', typesOk, { argAccuracy, problems })
}
