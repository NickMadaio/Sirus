import { describe, expect, it } from 'vitest'
import {
  downloadView,
  progressFraction,
  progressText,
  type DownloadInfo,
} from './download-format.js'

const info = (extra: Partial<DownloadInfo> = {}): DownloadInfo => ({
  status: 'missing',
  enabled: true,
  ...extra,
})

describe('progress words', () => {
  it('names each phase, with megabytes while downloading', () => {
    expect(progressText({ phase: 'manifest', receivedBytes: 0 })).toBe('Getting the list')
    expect(progressText({ phase: 'download', receivedBytes: 0, totalBytes: 112_000_000 })).toBe(
      'Downloading',
    )
    expect(
      progressText({ phase: 'download', receivedBytes: 33_600_000, totalBytes: 112_000_000 }),
    ).toBe('Downloading · 34 of 112 MB')
    expect(progressText({ phase: 'download', receivedBytes: 5_000_000 })).toBe('Downloading · 5 MB')
    expect(progressText({ phase: 'verify', receivedBytes: 1, totalBytes: 1 })).toBe('Checking')
    expect(progressText({ phase: 'extract', receivedBytes: 1 })).toBe('Unpacking')
    expect(progressText({ phase: 'other', receivedBytes: 1 })).toBe('Working')
  })

  it('gives a fraction only when the size is known, kept between 0 and 1', () => {
    expect(progressFraction({ phase: 'download', receivedBytes: 1, totalBytes: 4 })).toBe(0.25)
    expect(progressFraction({ phase: 'download', receivedBytes: 9, totalBytes: 4 })).toBe(1)
    expect(progressFraction({ phase: 'download', receivedBytes: 1 })).toBeNull()
    expect(progressFraction({ phase: 'download', receivedBytes: 1, totalBytes: 0 })).toBeNull()
  })
})

describe('what to show under a download switch', () => {
  it('shows nothing until the core has answered, or while the switch is off and nothing is there', () => {
    expect(downloadView(null, true)).toBe('hidden')
    expect(downloadView(info(), false)).toBe('hidden')
  })

  it('asks to save first, then offers the install', () => {
    expect(downloadView(info({ enabled: false }), true)).toBe('save-first')
    expect(downloadView(info({ enabled: true }), true)).toBe('install')
  })

  it('follows a download that is under way, ready or failed, whatever the switch says', () => {
    expect(downloadView(info({ status: 'downloading' }), false)).toBe('downloading')
    expect(downloadView(info({ status: 'ready' }), false)).toBe('ready')
    expect(downloadView(info({ status: 'error' }), false)).toBe('error')
  })
})
