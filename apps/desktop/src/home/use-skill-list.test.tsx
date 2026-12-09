// @vitest-environment happy-dom
import type { SkillInfo } from '@sirus/app-api'
import { act, cleanup, renderHook } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSkillList } from './use-skill-list.js'

afterEach(cleanup)

const skill = (name: string): SkillInfo => ({
  name,
  description: 'd',
  source: 'global',
  folder: `/x/${name}`,
  enabled: true,
})

describe('useSkillList', () => {
  it('loads for the project, and again on refresh', async () => {
    const load = vi.fn((id?: string) => Promise.resolve([skill(id ?? 'none')]))
    const { result } = renderHook(() => useSkillList(load, 'p1'))
    await vi.waitFor(() => {
      expect(result.current.skills.map((s) => s.name)).toEqual(['p1'])
    })
    load.mockImplementation(() => Promise.resolve([skill('fresh')]))
    await act(() => {
      result.current.refresh()
    })
    await vi.waitFor(() => {
      expect(result.current.skills.map((s) => s.name)).toEqual(['fresh'])
    })
  })

  it('keeps the last list when a refresh fails, and does nothing without a loader', async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce([skill('a')])
      .mockRejectedValue(new Error('down'))
    const { result } = renderHook(() => useSkillList(load, undefined))
    await vi.waitFor(() => {
      expect(result.current.skills).toHaveLength(1)
    })
    await act(() => {
      result.current.refresh()
    })
    await Promise.resolve()
    expect(result.current.skills).toHaveLength(1)
    const idle = renderHook(() => useSkillList(undefined, undefined))
    await act(() => {
      idle.result.current.refresh()
    })
    expect(idle.result.current.skills).toEqual([])
  })

  it('drops a late answer for an earlier project', async () => {
    let finishFirst: (list: readonly SkillInfo[]) => void = () => undefined
    const load = vi.fn((id?: string) =>
      id === 'old'
        ? new Promise<readonly SkillInfo[]>((resolve) => {
            finishFirst = resolve
          })
        : Promise.resolve([skill('new')]),
    )
    const { result, rerender } = renderHook(({ id }) => useSkillList(load, id), {
      initialProps: { id: 'old' },
    })
    rerender({ id: 'next' })
    await vi.waitFor(() => {
      expect(result.current.skills.map((s) => s.name)).toEqual(['new'])
    })
    finishFirst([skill('stale')])
    await Promise.resolve()
    expect(result.current.skills.map((s) => s.name)).toEqual(['new'])
  })
})
