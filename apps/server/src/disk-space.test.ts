import { describe, expect, it } from 'vitest'
import { freeDiskBytesFor, modelDirCandidates } from './disk-space.js'

describe('modelDirCandidates', () => {
  it('prefers OLLAMA_MODELS, then the default models folder, then the home folder', () => {
    expect(modelDirCandidates({ OLLAMA_MODELS: '/m' }, '/h')).toEqual([
      '/m',
      '/h/.ollama/models',
      '/h/.ollama',
      '/h',
    ])
    expect(modelDirCandidates({}, '/h')).toEqual(['/h/.ollama/models', '/h/.ollama', '/h'])
  })
})

describe('freeDiskBytesFor', () => {
  it('reads free bytes (available blocks times block size) of the first folder that answers', async () => {
    const asked: string[] = []
    const free = await freeDiskBytesFor(['/missing', '/h'], (dir) => {
      asked.push(dir)
      return dir === '/h'
        ? Promise.resolve({ bavail: 1000n, bsize: 4096n })
        : Promise.reject(new Error('ENOENT'))
    })
    expect(asked).toEqual(['/missing', '/h'])
    expect(free).toBe(4_096_000)
  })

  it('is undefined when no folder can be read', async () => {
    expect(await freeDiskBytesFor(['/a'], () => Promise.reject(new Error('no')))).toBeUndefined()
  })
})
