import { describe, expect, it } from 'vitest'
import { decideByTable } from './policy.js'
import { extractFeatures } from './features.js'

const skillOf = (text: string, gitRepo = false): string =>
  decideByTable(extractFeatures({ text, gitRepo })).skill

describe('requests that need the web go to research', () => {
  it.each([
    'look up the Qwen4 release notes',
    'read the Qwen4 release notes',
    'what are the release notes for Ollama 0.9',
    "what's new in Node 24",
    'what is new with Tauri v2',
    'show me the changelog for vite',
    'latest Swift version',
    'go to qwen.ai and tell me about the new model',
    'open https://huggingface.co/Qwen and summarize it',
    'open huggingface.co and tell me the newest model',
    'read example.com/blog/post for me',
    'visit www.ollama.com and list the models',
    'search for the best local coding model',
    'browse the web for tiny llama benchmarks',
    'browsing online for a good keyboard',
    'browse example.com for the pricing',
    'browse that site and tell me what it says',
  ])('"%s" is research', (text) => {
    expect(skillOf(text)).toBe('research')
  })

  it.each([
    ['open Safari and go to github.com', 'computer'],
    ['go to example.com and click on the login button', 'computer'],
    ['open the Mail app', 'computer'],
    ['click on the blue button', 'computer'],
  ])('"%s" is still %s, because it orders actions', (text, skill) => {
    expect(skillOf(text)).toBe(skill)
  })

  it.each([
    ['go to example.com and type my name into the form', 'chat'],
    ['open notes.md and fix the typo', 'code'],
    ['read main.ts and explain the bug', 'code'],
    ['read config.json', 'code'],
    ['browse the files in this repo', 'code'],
    ['browse the folder and rename the old files', 'code'],
    ['go to example.com and play the video', 'chat'],
    ['go to example.com and buy the cheapest one', 'chat'],
    ['go to example.com and post a comment', 'chat'],
    ['tell me a joke', 'chat'],
    ['what is on my screen?', 'chat'],
  ])('"%s" is not research (%s)', (text, skill) => {
    expect(skillOf(text)).toBe(skill)
  })
})
