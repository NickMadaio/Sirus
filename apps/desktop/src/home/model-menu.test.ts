import type { ModelSummary } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import { SEED_MODELS } from '../mock/seed.js'
import { groupModels, nextIndex, orderModels, placeMenu } from './model-menu.js'

describe('groupModels', () => {
  it('groups by tier as Fast, Balanced, Large', () => {
    const groups = groupModels(SEED_MODELS)
    expect(groups.map((g) => g.label)).toEqual(['Fast', 'Balanced', 'Large'])
    expect(groups.map((g) => g.models.map((m) => m.name))).toEqual([
      ['llama3.2:3b', 'gemma3:12b'],
      ['qwen3:32b'],
      ['llama3.3:70b'],
    ])
  })

  it('drops empty groups', () => {
    expect(groupModels(SEED_MODELS.slice(0, 1)).map((g) => g.label)).toEqual(['Balanced'])
  })

  it('makes one unlabelled group when no model has a profile', () => {
    const bare: ModelSummary[] = SEED_MODELS.map((m) => ({ ...m, profile: undefined }))
    const groups = groupModels(bare)
    expect(groups).toHaveLength(1)
    expect(groups[0]?.label).toBeUndefined()
    expect(groups[0]?.models).toHaveLength(4)
  })

  it('puts unprofiled models last under Other when some have a profile', () => {
    const mixed: ModelSummary[] = SEED_MODELS.slice(0, 2).map((m, i) =>
      i === 0 ? { ...m, profile: undefined } : m,
    )
    expect(groupModels(mixed).map((g) => g.label)).toEqual(['Fast', 'Other'])
  })

  it('returns nothing for no models', () => {
    expect(groupModels([])).toEqual([])
  })
})

describe('placeMenu', () => {
  const viewport = { width: 1000, height: 800 }

  it('opens upward when the anchor sits low, capped at 420px', () => {
    const p = placeMenu({ left: 100, top: 700, bottom: 724 }, viewport)
    expect(p).toEqual({ up: true, maxHeight: 420, width: 340, shiftX: 0, lift: 0 })
  })

  it('shrinks to the space available', () => {
    const p = placeMenu({ left: 100, top: 300, bottom: 324 }, { width: 1000, height: 400 })
    expect(p.up).toBe(true)
    expect(p.maxHeight).toBe(300 - 16 - 8)
  })

  it('opens downward when there is more room below', () => {
    const p = placeMenu({ left: 100, top: 40, bottom: 64 }, viewport)
    expect(p.up).toBe(false)
    expect(p.maxHeight).toBe(420)
  })

  it('clears the top of the whole composer, not just the trigger row', () => {
    const p = placeMenu({ left: 100, top: 690, bottom: 714, clearTop: 629 }, viewport)
    expect(p.up).toBe(true)
    expect(p.lift).toBe(61)
    expect(p.maxHeight).toBe(420)
    const tight = placeMenu(
      { left: 100, top: 400, bottom: 424, clearTop: 300 },
      { width: 1000, height: 500 },
    )
    expect(tight.maxHeight).toBe(300 - 16 - 8)
  })

  it('clamps to the right and left edges', () => {
    expect(placeMenu({ left: 900, top: 700, bottom: 724 }, viewport).shiftX).toBe(-256)
    expect(placeMenu({ left: -20, top: 700, bottom: 724 }, viewport).shiftX).toBe(36)
  })

  it('narrows the menu in a narrow window', () => {
    const p = placeMenu({ left: 10, top: 700, bottom: 724 }, { width: 300, height: 800 })
    expect(p.width).toBe(268)
    expect(p.shiftX).toBe(6)
  })
})

describe('nextIndex', () => {
  it('moves by arrow, clamps at the ends and honours Home and End', () => {
    expect(nextIndex('ArrowDown', 0, 3)).toBe(1)
    expect(nextIndex('ArrowDown', 2, 3)).toBe(2)
    expect(nextIndex('ArrowUp', 0, 3)).toBe(0)
    expect(nextIndex('ArrowUp', 2, 3)).toBe(1)
    expect(nextIndex('Home', 2, 3)).toBe(0)
    expect(nextIndex('End', 0, 3)).toBe(2)
    expect(nextIndex('a', 0, 3)).toBeUndefined()
  })
})

describe('orderModels', () => {
  const mk = (name: string, loaded: boolean, ownedBySirus: boolean): ModelSummary => ({
    name,
    sizeBytes: 1,
    capabilities: { tools: true, vision: false, thinking: false, embedding: false },
    loaded,
    ownedBySirus,
  })
  const list = [mk('a', true, false), mk('b', false, false), mk('c', true, true)]

  it("lists the model in use, then SIRUS's loaded ones, then the rest", () => {
    expect(orderModels(list, 'b').map((m) => m.name)).toEqual(['b', 'c', 'a'])
    expect(orderModels(list).map((m) => m.name)).toEqual(['c', 'a', 'b'])
  })
})
