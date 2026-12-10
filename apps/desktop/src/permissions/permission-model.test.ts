import { describe, expect, it } from 'vitest'
import { PERMISSION_ROWS, rowView, statusLabel } from './permission-model.js'

describe('permission rows', () => {
  it('has one row per permission SIRUS uses, each with a reason and a settings pane', () => {
    expect(PERMISSION_ROWS.map((row) => row.id)).toEqual([
      'accessibility',
      'screenRecording',
      'notifications',
    ])
    for (const row of PERMISSION_ROWS) {
      expect(row.why.length).toBeGreaterThan(10)
      expect(row.pane).toBeTruthy()
    }
  })
})

describe('rowView', () => {
  const view = (
    id: Parameters<typeof rowView>[0],
    granted: boolean | undefined,
    returned = false,
    reason?: string,
  ) => rowView(id, { granted, returnedFromSettings: returned, ...(reason ? { reason } : {}) })

  it('shows checking until the first answer, with no buttons', () => {
    expect(view('accessibility', undefined)).toMatchObject({
      status: 'checking',
      canGrant: false,
      canOpenSettings: false,
    })
  })

  it('shows granted with nothing left to do', () => {
    expect(view('screenRecording', true)).toMatchObject({
      status: 'granted',
      canGrant: false,
      canOpenSettings: false,
    })
  })

  it('offers Grant and System Settings while not granted', () => {
    expect(view('accessibility', false)).toMatchObject({
      status: 'not_granted',
      canGrant: true,
      canOpenSettings: true,
    })
  })

  it('names SIRUS Helper and offers a reset once the user came back from Settings and it is still off', () => {
    for (const id of ['accessibility', 'screenRecording'] as const) {
      const back = view(id, false, true)
      expect(back.status).toBe('not_granted')
      expect(back.canReset).toBe(true)
      expect(back.detail).toContain('SIRUS Helper')
      expect(back.detail).toContain('older')
    }
    expect(view('accessibility', false, false).canReset).toBe(false)
    expect(view('accessibility', true, true).canReset).toBe(false)
  })

  it('cannot prompt twice: a denied notification only offers System Settings', () => {
    expect(rowView('notifications', { granted: false, denied: true })).toMatchObject({
      status: 'not_granted',
      canGrant: false,
      canOpenSettings: true,
    })
  })

  it('explains an unavailable permission and offers nothing', () => {
    expect(
      view('accessibility', undefined, false, 'The SIRUS helper was not found.'),
    ).toMatchObject({
      status: 'unavailable',
      canGrant: false,
      canOpenSettings: false,
      detail: 'The SIRUS helper was not found.',
    })
  })

  it('labels every status in plain words', () => {
    expect(statusLabel('granted')).toBe('Granted')
    expect(statusLabel('not_granted')).toBe('Not granted')
    expect(statusLabel('checking')).toBe('Checking…')
    expect(statusLabel('unavailable')).toBe('Unavailable')
  })
})
