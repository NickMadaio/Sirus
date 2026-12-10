import { describe, expect, it } from 'vitest'
import { modelInfo } from './testing/models.js'
import { chooseStarter, noStarterError } from './starter-model.js'
import type { LoadAssessment } from './model-loader.js'

const GIB = 1024 ** 3
const roster = [
  modelInfo('big:32b', { sizeBytes: 20 * GIB }),
  modelInfo('small:1b', { sizeBytes: 1 * GIB }),
  modelInfo('mid:8b', { sizeBytes: 5 * GIB }),
  modelInfo('embed:1b', { sizeBytes: 0.5 * GIB }),
]

const assessFits = (fitting: readonly string[]) => (name: string) =>
  Promise.resolve({ fit: { fits: fitting.includes(name) } } as unknown as LoadAssessment)

const base = {
  roster,
  roleModel: undefined,
  builtinModel: undefined,
  isChatModel: (name: string) => Promise.resolve(name !== 'embed:1b'),
}

describe('chooseStarter', () => {
  it('prefers the role model, then the built-in model, when installed and fitting', async () => {
    const all = assessFits(['big:32b', 'small:1b', 'mid:8b'])
    expect(
      await chooseStarter({ ...base, roleModel: 'mid:8b', builtinModel: 'small:1b', assess: all }),
    ).toBe('mid:8b')
    expect(
      await chooseStarter({ ...base, roleModel: 'gone:1b', builtinModel: 'big:32b', assess: all }),
    ).toBe('big:32b')
  })

  it('skips a role model that does not fit', async () => {
    const pick = await chooseStarter({
      ...base,
      roleModel: 'big:32b',
      builtinModel: 'mid:8b',
      assess: assessFits(['mid:8b', 'small:1b']),
    })
    expect(pick).toBe('mid:8b')
  })

  it('falls back to the smallest chat model that fits, never an embedding model', async () => {
    const pick = await chooseStarter({
      ...base,
      assess: assessFits(['big:32b', 'mid:8b', 'small:1b', 'embed:1b']),
    })
    expect(pick).toBe('small:1b')
    const noSmall = await chooseStarter({ ...base, assess: assessFits(['big:32b', 'mid:8b']) })
    expect(noSmall).toBe('mid:8b')
  })

  it('returns nothing when nothing fits or nothing is installed', async () => {
    expect(await chooseStarter({ ...base, assess: assessFits([]) })).toBeUndefined()
    expect(await chooseStarter({ ...base, roster: [], assess: assessFits([]) })).toBeUndefined()
  })
})

describe('noStarterError', () => {
  it('says what to do for each case', () => {
    expect(noStarterError(0).message).toMatch(/ollama pull/)
    expect(noStarterError(0).message).toMatch(/built-in model/)
    expect(noStarterError(3).message).toMatch(
      /No model fits in memory right now.*Settings › Models/,
    )
  })
})
