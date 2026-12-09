import { closing, opening, runCall } from './awareness-script.js'
import { streamAnswer, type Script } from './script-kit.js'

const SUMMARY = [
  'I opened the project page in my own browser, since it needs JavaScript to show its release notes.',
  '',
  'The latest release is **v2.4**. It adds offline mode and fixes the sync bug you hit last week.',
].join('\n')

/** A research turn that falls back to the browser: a search answered by it, then open and read. */
export const browserScript: Script = async function* (ctx) {
  yield* opening(ctx)
  yield* runCall(ctx, {
    n: 1,
    name: 'web_search',
    label: 'Search the web',
    args: { query: 'acme sync release notes' },
    summary: '5 results from the browser',
    source: 'browser',
    ms: 900,
    untrusted: true,
  })
  yield* runCall(ctx, {
    n: 2,
    name: 'browser_open',
    label: 'Open the release page',
    args: { url: 'https://www.acme.example/releases' },
    summary: 'Opened Releases - Acme',
    ms: 800,
    untrusted: true,
  })
  yield* runCall(ctx, {
    n: 3,
    name: 'browser_read',
    label: 'Read the page',
    args: { maxChars: 8000 },
    summary: 'Read 2,310 characters',
    ms: 500,
    untrusted: true,
  })
  yield* streamAnswer(ctx, SUMMARY)
  yield* closing(SUMMARY, 3)
}
