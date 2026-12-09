import type { CardAnswer, PendingCard, SirusConnection, TaskInput } from './reference-client.js'

export const USAGE = `sirus-mcp-client: a small client for the SIRUS MCP server.

  sirus-mcp-client run <prompt> [--skill chat|code|research] [--model m] [--num-ctx n]
                               [--mode blocking|poll|tasks] [--project id]
  sirus-mcp-client projects | sessions [projectId] | session <id> | models

  --data-dir <path>   point the server at another data folder
  --server <path>     the server's bin.js (default: the built one next to this file)
`

export function flag(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(name)
  return index === -1 ? undefined : argv[index + 1]
}

export function describeCard(card: PendingCard): string {
  const head = card.kind === 'question' ? (card.prompt ?? 'Question') : (card.title ?? 'Approval')
  const items = card.items.map((item) => `  [${item.id}] ${item.label}`).join('\n')
  return `${head}\n${items}`
}

/** Read the user's reply to a card: `a` approves all, `n` none, or item ids separated by commas. */
export function parseReply(card: PendingCard, reply: string): CardAnswer {
  const text = reply.trim()
  if (card.kind === 'question') {
    return card.choices?.some((choice) => choice.id === text) === true ? { choice: text } : { text }
  }
  if (text === 'a') return { decision: 'approve_all' }
  if (text === 'n' || text === '') return { decision: 'deny_all' }
  return { itemIds: text.split(',').map((id) => id.trim()) }
}

function taskInputFrom(prompt: string, rest: readonly string[]): TaskInput {
  const skill = flag(rest, '--skill')
  const numCtx = flag(rest, '--num-ctx')
  const mode = flag(rest, '--mode')
  const model = flag(rest, '--model')
  const projectId = flag(rest, '--project')
  return {
    prompt,
    ...(skill === undefined ? {} : { skill: skill as NonNullable<TaskInput['skill']> }),
    ...(numCtx === undefined ? {} : { numCtx: Number(numCtx) }),
    ...(mode === undefined ? {} : { mode: mode as NonNullable<TaskInput['mode']> }),
    ...(model === undefined ? {} : { model }),
    ...(projectId === undefined ? {} : { projectId }),
  }
}

export async function runCommand(
  connection: SirusConnection,
  argv: readonly string[],
  out: (text: string) => void,
  usage: (text: string) => void,
): Promise<number> {
  const [command, ...rest] = argv
  const positional = rest.filter(
    (arg, index) => !arg.startsWith('--') && !rest[index - 1]?.startsWith('--'),
  )
  if (command === 'run') {
    const prompt = positional.join(' ')
    if (prompt === '') throw new Error('run needs a prompt')
    const done = await connection.runTask(taskInputFrom(prompt, rest))
    out(
      JSON.stringify(
        { taskId: done.taskId, state: done.state, result: done.result, error: done.error },
        null,
        2,
      ),
    )
  } else if (command === 'projects') {
    out(JSON.stringify(await connection.listProjects(), null, 2))
  } else if (command === 'sessions') {
    out(JSON.stringify(await connection.listSessions(positional[0]), null, 2))
  } else if (command === 'session') {
    const id = positional[0]
    if (id === undefined) throw new Error('session needs an id')
    out(JSON.stringify(await connection.getSession(id), null, 2))
  } else if (command === 'models') {
    out(JSON.stringify(await connection.models(), null, 2))
  } else {
    usage(USAGE)
    return command === undefined || command === '--help' ? 0 : 2
  }
  return 0
}
