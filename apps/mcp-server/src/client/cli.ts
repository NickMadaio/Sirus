#!/usr/bin/env node
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { USAGE, describeCard, flag, parseReply, runCommand } from './commands.js'
import { connectSirus, type CardAnswer, type PendingCard } from './reference-client.js'

const out = (text: string): void => {
  process.stdout.write(`${text}\n`)
}

/** Ask on the terminal. Prompts go to stderr so stdout stays the command's answer. */
async function askUser(card: PendingCard): Promise<CardAnswer> {
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  try {
    out(describeCard(card))
    const hint = card.kind === 'question' ? 'answer> ' : 'approve (a=all, n=none, or ids a,b)> '
    return parseReply(card, await rl.question(hint))
  } finally {
    rl.close()
  }
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2)
  if (argv.length === 0 || argv.includes('--help')) {
    process.stderr.write(USAGE)
    return 0
  }
  const dataDir = flag(argv, '--data-dir')
  const entry = flag(argv, '--server') ?? fileURLToPath(new URL('../bin.js', import.meta.url))
  const connection = await connectSirus({
    args: [entry, ...(dataDir === undefined ? [] : ['--data-dir', dataDir])],
    onApproval: askUser,
    onProgress: (line) => {
      process.stderr.write(`  ${line}\n`)
    },
  })
  try {
    return await runCommand(connection, argv, out, (text) => process.stderr.write(text))
  } finally {
    await connection.close()
  }
}

main().then(
  (code) => {
    process.exitCode = code
  },
  (error: unknown) => {
    process.stderr.write(
      `sirus-mcp-client: ${error instanceof Error ? error.message : String(error)}\n`,
    )
    process.exitCode = 1
  },
)
