import { describe, expect, it } from 'vitest'
import {
  COMPUTER_OFF_MESSAGE,
  COMPUTER_PLATFORM_MESSAGE,
  computerAvailability,
} from './computer-availability.js'
import { computerHint } from './computer-hints.js'

describe('the computer-use hint for chat and research', () => {
  it('when computer use is off, says SIRUS can do it once it is turned on in Settings', () => {
    const hint = computerHint('chat', computerAvailability(false, 'darwin'))
    expect(hint).toContain('Let SIRUS use apps on this Mac')
    expect(hint).toContain('Settings')
    expect(hint).toContain('Do not tell the user to do it by hand')
    expect(computerHint('research', computerAvailability(false, 'darwin'))).toBe(hint)
  })

  it('when it is on, points the model at use_computer', () => {
    const hint = computerHint('chat', computerAvailability(true, 'darwin'))
    expect(hint).toContain('use_computer')
    expect(hint).not.toContain('Settings')
  })

  it('says nothing off a Mac, where SIRUS cannot do it', () => {
    expect(computerHint('chat', computerAvailability(true, 'linux'))).toBeUndefined()
    expect(computerHint('chat', { available: false, reason: COMPUTER_PLATFORM_MESSAGE })).toBe(
      undefined,
    )
  })

  it('says nothing for skills that have their own tools, or when unknown', () => {
    expect(computerHint('code', computerAvailability(false, 'darwin'))).toBeUndefined()
    expect(computerHint('computer', computerAvailability(true, 'darwin'))).toBeUndefined()
    expect(computerHint('chat', undefined)).toBeUndefined()
    expect(computerHint('chat', { available: false, reason: 'other' })).toBeUndefined()
    expect(COMPUTER_OFF_MESSAGE).toContain('Let SIRUS use apps on this Mac')
  })
})
