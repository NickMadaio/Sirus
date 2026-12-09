import { closing, opening, runCall } from './awareness-script.js'
import { streamAnswer, type Script } from './script-kit.js'

/** A turn that was sent with a user skill: the model opens it, then an extra file, then answers. */
export const skillScript: Script = async function* (ctx) {
  const name = ctx.userSkill ?? 'a-skill'
  yield* opening(ctx)
  yield* runCall(ctx, {
    n: 1,
    name: 'use_skill',
    label: `Loading the ${name} skill`,
    args: { name },
    summary: `Skill: ${name}. 1 other file: template.md`,
    ms: 380,
    untrusted: true,
  })
  yield* runCall(ctx, {
    n: 2,
    name: 'read_skill_file',
    label: 'Reading template.md',
    args: { name, path: 'template.md' },
    summary: 'Read template.md (24 lines).',
    ms: 320,
    untrusted: true,
  })
  const answer = `I followed the **${name}** skill. Here is what it asked for, applied to your message.`
  yield* streamAnswer(ctx, answer)
  yield* closing(answer, 2)
}
