import type { ModelRole, RouterSkill } from '../types.js'

/** One labelled request: what it should route to, and what a scripted router model says if asked. */
export interface RoutingCase {
  readonly text: string
  readonly skill: RouterSkill
  /** The roles that would serve it well. */
  readonly roles: readonly ModelRole[]
  readonly attachments?: readonly string[]
  readonly gitRepo?: boolean
  /** The answer a scripted router model gives, for requests the table is unsure about. */
  readonly router?: {
    readonly skill: RouterSkill
    readonly role: ModelRole
    readonly confidence: number
  }
}

const CHAT: readonly ModelRole[] = ['small', 'standard']
const CODE: readonly ModelRole[] = ['coder', 'standard', 'large']
const RESEARCH: readonly ModelRole[] = ['standard', 'large']
const COMPUTER: readonly ModelRole[] = ['standard', 'large']

/** 48 requests, labelled by hand. Three of them are ones the keyword table cannot settle. */
export const ROUTING_CASES: readonly RoutingCase[] = [
  { text: 'hi', skill: 'chat', roles: CHAT },
  { text: 'thanks, that helped a lot', skill: 'chat', roles: CHAT },
  { text: 'good morning!', skill: 'chat', roles: CHAT },
  { text: 'tell me a joke', skill: 'chat', roles: CHAT },
  { text: 'How are you today?', skill: 'chat', roles: CHAT },
  { text: 'Explain the idea of opportunity cost in simple words', skill: 'chat', roles: CHAT },
  {
    text: 'Help me write a kind message to my neighbour about the noise',
    skill: 'chat',
    roles: CHAT,
  },
  { text: "What's a good name for a cat that likes boxes?", skill: 'chat', roles: CHAT },
  {
    text: 'Rephrase this to sound more polite: send me the numbers now',
    skill: 'chat',
    roles: CHAT,
  },
  { text: 'Give me three ideas for a birthday dinner for my sister', skill: 'chat', roles: CHAT },
  { text: 'Why is the sky blue?', skill: 'chat', roles: CHAT },
  {
    text: 'How should I plan a weekend trip to Lisbon with a toddler?',
    skill: 'chat',
    roles: CHAT,
  },
  { text: 'fix the failing test in src/utils.ts', skill: 'code', roles: CODE },
  { text: 'Refactor the parser function to use early returns', skill: 'code', roles: CODE },
  { text: 'run the tests and tell me what broke', skill: 'code', roles: CODE },
  { text: 'rename the folder drafts to archive', skill: 'code', roles: CODE },
  {
    text: 'What does this stack trace mean? TypeError: undefined is not a function',
    skill: 'code',
    roles: CODE,
  },
  { text: 'write a python script that renames my photos by date', skill: 'code', roles: CODE },
  { text: 'Add a login endpoint to the API', skill: 'code', roles: CODE, gitRepo: true },
  { text: 'commit my changes with a clear message', skill: 'code', roles: CODE },
  { text: 'copy the contents of notes.md to the clipboard', skill: 'code', roles: CODE },
  { text: 'change the button colour to green', skill: 'code', roles: CODE, gitRepo: true },
  { text: 'install the dependencies and build the project', skill: 'code', roles: CODE },
  { text: 'Why does my regex not match dates like 2026-12-09?', skill: 'code', roles: CODE },
  {
    text: 'look at this and tell me what it does',
    skill: 'code',
    roles: CODE,
    attachments: ['main.rs'],
  },
  { text: 'delete the temp files in ~/Downloads', skill: 'code', roles: CODE },
  {
    text: 'make this faster',
    skill: 'code',
    roles: CODE,
    router: { skill: 'code', role: 'coder', confidence: 0.8 },
  },
  { text: 'research the best budget laptops for students', skill: 'research', roles: RESEARCH },
  {
    text: "What's the latest news on the Mars sample return mission?",
    skill: 'research',
    roles: RESEARCH,
  },
  { text: 'compare Postgres and MySQL for a small web shop', skill: 'research', roles: RESEARCH },
  { text: 'Who was the first woman to win a Nobel Prize?', skill: 'research', roles: RESEARCH },
  {
    text: 'find out when the next solar eclipse is visible from Spain',
    skill: 'research',
    roles: RESEARCH,
  },
  { text: 'Look up the current price of gold', skill: 'research', roles: RESEARCH },
  {
    text: 'Summarise this article for me https://example.com/a/b',
    skill: 'research',
    roles: RESEARCH,
  },
  { text: 'What are the pros and cons of heat pumps?', skill: 'research', roles: RESEARCH },
  {
    text: 'read this and list the key dates',
    skill: 'research',
    roles: RESEARCH,
    attachments: ['report.pdf'],
  },
  {
    text: 'research the best test framework for a TypeScript monorepo',
    skill: 'research',
    roles: RESEARCH,
    router: { skill: 'research', role: 'standard', confidence: 0.9 },
  },
  {
    text: 'Where can I read about how git rebase works?',
    skill: 'research',
    roles: RESEARCH,
    router: { skill: 'research', role: 'standard', confidence: 0.75 },
  },
  { text: 'open Safari and go to the weather page', skill: 'computer', roles: COMPUTER },
  { text: 'open the Notes app and add a reminder to buy milk', skill: 'computer', roles: COMPUTER },
  { text: 'click on the Save button in this window', skill: 'computer', roles: COMPUTER },
  { text: 'click the Next button on my screen', skill: 'computer', roles: COMPUTER },
  { text: 'switch to Slack and read my latest message', skill: 'computer', roles: COMPUTER },
  {
    text: 'in the Mail app, find the email from Sam and archive it',
    skill: 'computer',
    roles: COMPUTER,
  },
  { text: 'turn up the volume in System Settings', skill: 'computer', roles: COMPUTER },
  {
    text: 'use my mac to show the Downloads folder in Finder',
    skill: 'computer',
    roles: COMPUTER,
  },
  {
    text: 'what is in this picture?',
    skill: 'chat',
    roles: ['vision'],
    attachments: ['photo.jpg'],
  },
  {
    text: 'read the text in this screenshot',
    skill: 'chat',
    roles: ['vision'],
    attachments: ['screen.png'],
  },
]
