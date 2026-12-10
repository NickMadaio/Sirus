import { PolicyTableSchema, type PolicyTable } from './policy-schema.js'

const RESEARCH_WORDS = [
  'research', 'look up', 'search the web', 'search for', 'find out', 'latest', 'news',
  'source', 'sources', 'compare', 'comparison', 'cite', 'citation', 'citations',
  'investigate', 'read about', 'tutorial', 'pros and cons', 'in depth', 'literature', 'statistics', 'who is', 'who was',
  'release notes', 'changelog', 'patch notes',
] // prettier-ignore

/** Web address endings that are not file extensions, so "open notes.md" stays a code request. */
const WEB_TLDS = 'com|org|net|io|dev|ai|co|edu|gov|info|xyz|me|tv|wiki|news|blog|uk|de|fr|ca|au'
/** Words that make "go to <site>" an order to operate the page, which research cannot do. */
const PAGE_ACTIONS = String.raw`type|press|drag|fill|tap|click|double-click|scroll|log in|sign in|submit|upload|download|play|buy|send|post|star`

/** Words (or an address) that show "browse" means the web, not "browse the files in this repo". */
const WEB_CONTEXT = String.raw`web|internet|online|sites?|websites?|pages?|https?://|[\w-]+\.(?:${WEB_TLDS})`

const RESEARCH_PATTERNS = [
  String.raw`^(?=[\s\S]*(?:\b(?:${WEB_CONTEXT})\b|https?://))[\s\S]*?\bbrows(?:e|ing)\b`,
  String.raw`\bwhat(?:'s| is) new (?:in|with|for)\b`,
  // "go to <site>", "open <url>", "read <url>": reading a page, unless the message also orders actions on it.
  String.raw`^(?![\s\S]*(?<![\w/.-])(?:${PAGE_ACTIONS})\b)[\s\S]*?\b(?:go to|visit|browse to|navigate to|open|read|check out) (?:https?://)?(?:www\.)?[\w-]+(?:\.[\w-]+)*\.(?:${WEB_TLDS})(?![\w-])`,
  String.raw`\bwhat(?:'s| is) the (?:current|latest|newest|best)\b`,
  String.raw`\bhow (?:much|many) (?:does|do|is|are) .{0,40}\b(?:cost|price|worth)\b`,
  String.raw`\b(?:market|state of the art|trend)s?\b`,
]

const CODE_WORDS = [
  'code', 'bug', 'bugs', 'fix', 'test', 'tests', 'function', 'refactor', 'repo', 'repository',
  'file', 'files', 'folder', 'directory', 'script', 'compile', 'build', 'lint', 'git',
  'commit', 'install', 'edit', 'rename', 'delete', 'clipboard', 'stack trace', 'typescript',
  'python', 'regex', 'class', 'variable', 'endpoint', 'unit test',
] // prettier-ignore

const CODE_PATTERNS = [
  String.raw`\.(?:ts|tsx|js|jsx|py|json|md|txt|rs|go|java|sh|yaml|yml|toml|sql)\b`,
  String.raw`(?:^|\s)[~.]?/[\w.-]+/[\w./-]+`,
  String.raw`\b(?:npm|pnpm|yarn|pip|cargo|make)\s+\w+`,
  String.raw`\brun (?:the|my|this) (?:tests?|script|build|command)\b`,
]

const BRAND_APPS = 'safari|finder|slack|chrome|zoom'
/** App names that are also ordinary words ("the mail server"): only "the Mail app" counts. */
const COMMON_APPS = 'mail|messages|notes|calendar|reminders|music|photos'
const APPS = `${BRAND_APPS}|${COMMON_APPS}`
const NAME_ENDS = String.raw`(?=\s*(?:$|[.,;:!?\n])|\s+(?:and|then|to|so|now|please|app|application)\b)`

/** Asks to operate apps or the screen. Only used when the computer skill is available. */
const COMPUTER_PATTERNS = [
  String.raw`\b(?:open|launch|quit|switch to) (?:the |my )?(?:${BRAND_APPS})(?![\w./-])${NAME_ENDS}`,
  String.raw`\b(?:open|launch|quit|switch to) (?:the |my )?(?:${COMMON_APPS}) (?:app|application)\b`,
  String.raw`\b(?:in|using|with|from) (?:the |my )?(?:${APPS}) app\b`,
  String.raw`\b(?:click|double-click|right-click) (?:on|the)\b`,
  String.raw`\b(?:on|in|at) my (?:screen|desktop|mac|computer)\b`,
  String.raw`\b(?:use|control|operate) my (?:mac|computer)\b`,
  String.raw`\bsystem (?:settings|preferences)\b`,
]

/** Words that turn a question about the screen into an order to act on it. */
const CONTROL_VERBS = String.raw`open|type|press|close|drag|enter|select|go to|fill|tap|click|launch|quit|scroll|switch to|move|write into`
/** Words that show a question about files or the Mac is really about code or the news. */
const OTHER_VERBS = String.raw`bugs?|tests?|code|repo|commit|refactor|news|latest|edit|change|rename|fix|add|update|delete|write|create|move|replace`

/** A pattern that matches `phrase` only when the message does not also hold a word of `not`. */
const asking = (phrase: string, not: string): string =>
  String.raw`^(?![\s\S]*\b(?:${not})\b)[\s\S]*?${phrase}`
const screenAsk = (phrase: string): string => asking(phrase, CONTROL_VERBS)
const macAsk = (phrase: string): string => asking(phrase, OTHER_VERBS)

/**
 * Questions about what is on screen. They only read, so they go to chat (which can use
 * `look_at_screen`), ahead of the computer rule that would match "on my screen".
 */
const SCREEN_PATTERNS = [
  screenAsk(String.raw`\bwhat(?:'s| is| was)? (?:on|in) (?:my|this|the|that) (?:screen|display|window)\b`),
  screenAsk(String.raw`\bwhat am i (?:looking at|viewing|seeing)\b`),
  screenAsk(String.raw`\b(?:read|describe|summari[sz]e|look at) (?:my|the|this) (?:screen|window)\b`),
  screenAsk(String.raw`\b(?:what|which) app (?:am i (?:in|using)|is (?:in front|frontmost|active))\b`),
] // prettier-ignore

/**
 * Questions about what is open, the Mac's state, or where a file is. Read-only too, but below the
 * computer rule: "open Safari and check the battery" is still an order.
 */
const MAC_PATTERNS = [
  macAsk(String.raw`\b(?:what|which) apps? (?:are|do i have) (?:open|running)\b`),
  macAsk(String.raw`\b(?:list|show) (?:me )?(?:my |the )?(?:open|running) apps\b`),
  macAsk(String.raw`\b(?:my|the) battery\b|\bhow much battery\b|\bbattery (?:level|percent|life)\b`),
  macAsk(String.raw`\bam i (?:plugged in|charging|online|connected)\b`),
  macAsk(String.raw`\bhow much (?:disk |storage )?(?:space|storage) (?:is |do i have )?(?:left|free)\b`),
  macAsk(String.raw`\b(?:free disk space|uptime)\b`),
  macAsk(String.raw`\bwhat version of macos\b`),
  macAsk(String.raw`\bis (?:my |the )?(?:wi-?fi|internet|network) (?:up|working|connected|down)\b`),
  macAsk(String.raw`\b(?:find|locate|search for) (?:the |my |a )?(?:file|document|pdf|folder)s?\b`),
  macAsk(String.raw`\bwhere (?:is|did i (?:save|put)) (?:the |my )[\w ]{1,30}?\b(?:file|pdf)\b`),
] // prettier-ignore

const DEFAULT_POLICY_DATA = {
  rules: [
    {
      id: 'vision',
      when: { attachments: ['image'] },
      skill: 'chat',
      role: 'vision',
      reason: 'an image is attached',
      priority: 90,
    },
    {
      id: 'screen-question',
      when: { patterns: SCREEN_PATTERNS },
      skill: 'chat',
      role: 'standard',
      reason: 'the request asks what is on screen, which only needs reading',
      priority: 20,
    },
    {
      id: 'mac-question',
      when: { patterns: MAC_PATTERNS },
      skill: 'chat',
      role: 'standard',
      reason: 'the request asks about this Mac or where a file is, which only needs reading',
      priority: 12,
    },
    {
      id: 'computer-words',
      when: { patterns: COMPUTER_PATTERNS },
      skill: 'computer',
      role: 'standard',
      reason: 'the request is about using apps on this Mac',
      priority: 15,
    },
    {
      id: 'computer-app',
      when: { appMention: true },
      skill: 'computer',
      role: 'standard',
      reason: 'the request is about doing something in an app on this Mac',
      priority: 15,
    },
    {
      id: 'code-words',
      when: { keywords: CODE_WORDS, patterns: CODE_PATTERNS },
      skill: 'code',
      role: 'coder',
      reason: 'the request is about code or files',
      priority: 10,
    },
    {
      id: 'research-words',
      when: { keywords: RESEARCH_WORDS, patterns: RESEARCH_PATTERNS },
      skill: 'research',
      role: 'standard',
      reason: 'the request needs looking things up',
      priority: 10,
    },
    {
      id: 'code-attachment',
      when: { attachments: ['code'] },
      skill: 'code',
      role: 'coder',
      reason: 'a code file is attached',
      priority: 9,
    },
    {
      id: 'repo-edit',
      when: {
        gitRepo: true,
        patterns: [String.raw`\b(?:add|change|update|implement|write|create|modify|remove|move)\b`],
      },
      skill: 'code',
      role: 'coder',
      reason: 'a change was asked for inside a git repository',
      priority: 8,
    },
    {
      id: 'link',
      when: { patterns: [String.raw`https?://\S+`] },
      skill: 'research',
      role: 'standard',
      reason: 'the request names a web page',
      priority: 6,
    },
    {
      id: 'document-attachment',
      when: { attachments: ['pdf', 'text'] },
      skill: 'research',
      role: 'standard',
      reason: 'a document is attached',
      priority: 6,
    },
    {
      id: 'chit-chat',
      when: { maxLength: 40 },
      skill: 'chat',
      role: 'small',
      reason: 'a short message',
      priority: 1,
    },
  ],
  skillRoles: { chat: 'small', code: 'coder', research: 'standard', computer: 'standard' },
  fallback: { skill: 'chat', role: 'standard', reason: 'no rule matched' },
} as const

/** The table SIRUS ships. It names no model; roles are resolved against what is installed. */
export const DEFAULT_POLICY: PolicyTable = PolicyTableSchema.parse(DEFAULT_POLICY_DATA)
