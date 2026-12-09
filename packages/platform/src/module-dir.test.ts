import { describe, expect, it } from 'vitest'
import { moduleDirOf } from './module-dir.js'

describe('moduleDirOf', () => {
  it('is the folder of the module file from a normal run', () => {
    const dir = moduleDirOf('file:///repo/packages/runtime/dist/assemble.js', {
      sea: false,
      execPath: '/x/node',
    })
    expect(dir).toBe('/repo/packages/runtime/dist')
  })

  it('is the folder of the executable inside a single executable app', () => {
    const dir = moduleDirOf('file:///anything/else.js', {
      sea: true,
      execPath: '/Apps/SIRUS.app/Contents/MacOS/sirus-server',
    })
    expect(dir).toBe('/Apps/SIRUS.app/Contents/MacOS')
  })

  it('uses the real process by default', () => {
    expect(moduleDirOf(import.meta.url)).toMatch(/platform[\\/]src$/)
  })
})
