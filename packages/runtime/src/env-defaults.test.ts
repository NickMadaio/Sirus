import { describe, expect, it } from 'vitest'
import {
  DEFAULT_OLLAMA_URL,
  normalizeOllamaHost,
  ollamaUrlFromEnv,
  resolveSirusHome,
} from './env-defaults.js'

describe('normalizeOllamaHost', () => {
  it('adds the scheme and port, and maps 0.0.0.0 to loopback', () => {
    expect(normalizeOllamaHost('box')).toBe('http://box:11434')
    expect(normalizeOllamaHost('0.0.0.0:9')).toBe('http://127.0.0.1:9')
    expect(normalizeOllamaHost('https://h.example/')).toBe('https://h.example')
  })
})

describe('ollamaUrlFromEnv', () => {
  it('falls back to the local default', () => {
    expect(ollamaUrlFromEnv({})).toBe(DEFAULT_OLLAMA_URL)
    expect(ollamaUrlFromEnv({ OLLAMA_HOST: '' })).toBe(DEFAULT_OLLAMA_URL)
    expect(ollamaUrlFromEnv({ OLLAMA_HOST: 'box' })).toBe('http://box:11434')
  })
})

describe('resolveSirusHome', () => {
  const env = { vars: {}, platform: 'linux', homeDir: '/home/sam' } as const
  it('honours SIRUS_HOME and the platform conventions', () => {
    expect(resolveSirusHome({ ...env, vars: { SIRUS_HOME: '/x' } })).toBe('/x')
    expect(resolveSirusHome(env)).toBe('/home/sam/.local/share/sirus')
    expect(resolveSirusHome({ ...env, vars: { XDG_DATA_HOME: '/xdg' } })).toBe('/xdg/sirus')
    expect(resolveSirusHome({ ...env, platform: 'darwin', homeDir: '/Users/s' })).toBe(
      '/Users/s/Library/Application Support/SIRUS',
    )
    expect(resolveSirusHome({ ...env, platform: 'win32', homeDir: 'C:\\u' })).toBe(
      'C:\\u\\AppData\\Roaming\\SIRUS',
    )
  })
})
