import { PolicyTableSchema, type PolicyTable } from './policy-schema.js'

const RESEARCH_WORDS = [
  'research', 'look up', 'search the web', 'search for', 'find out', 'latest', 'news',
  'source', 'sources', 'compare', 'comparison', 'cite', 'citation', 'citations',
  'investigate', 'read about', 'tutorial', 'pros and cons', 'in depth', 'literature', 'statistics', 'who is', 'who was',
] // prettier-ignore

const RESEARCH_PATTERNS = [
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

const APPS = 'mail|safari|messages|finder|notes|calendar|reminders|slack|chrome|music|photos|zoom'

/** Asks to operate apps or the screen. Only used when the computer skill is available. */
const COMPUTER_PATTERNS = [
  String.raw`\b(?:open|launch|quit|switch to) (?:the |my )?(?:${APPS})(?![\w./-])`,
  String.raw`\b(?:in|using|with|from) (?:the |my )?(?:${APPS}) app\b`,
  String.raw`\b(?:click|double-click|right-click) (?:on|the)\b`,
  String.raw`\b(?:on|in|at) my (?:screen|desktop|mac|computer)\b`,
  String.raw`\b(?:use|control|operate) my (?:mac|computer)\b`,
  String.raw`\bsystem (?:settings|preferences)\b`,
]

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
      id: 'computer-words',
      when: { patterns: COMPUTER_PATTERNS },
      skill: 'computer',
      role: 'standard',
      reason: 'the request is about using apps on this Mac',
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
