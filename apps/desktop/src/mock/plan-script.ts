import { closing, opening, runCall } from './awareness-script.js'
import { streamAnswer, type Script } from './script-kit.js'

const PLAN = [
  "Here's the plan. I haven't changed anything.",
  '',
  '1. Read the files this touches and the tests around them.',
  '2. Make the smallest change that fixes it, in one place.',
  '3. Run the tests and fix anything that breaks.',
  '4. Tell you what changed and how to undo it.',
  '',
  'Press Start when you want me to go ahead.',
].join('\n')

/** A turn in plan mode: look around with reads only, then answer with a numbered plan. */
export const planScript: Script = async function* (ctx) {
  yield* opening(ctx)
  yield* runCall(ctx, {
    n: 1,
    name: 'list_dir',
    label: 'Looking through the project',
    args: { path: '.' },
    summary: '14 items',
    ms: 260,
  })
  yield* runCall(ctx, {
    n: 2,
    name: 'read_file',
    label: 'Read src/index.ts',
    args: { path: 'src/index.ts' },
    summary: '48 lines',
    ms: 180,
  })
  yield* streamAnswer(ctx, PLAN)
  yield* closing(PLAN, 2)
}
