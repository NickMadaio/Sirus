import { afterEach, describe, expect, it } from 'vitest'
import { resolveNotePath } from './note-path.js'
import { cleanupTemp, tempDir } from './test-helpers.js'

afterEach(cleanupTemp)

describe('resolveNotePath and the .brain guard', () => {
  it.each(['.brain/brain.json', '.Brain/brain.json', '.BRAIN/locks/x', '.bRaIn', '.Brain'])(
    'refuses %s whatever its case (case-insensitive volumes)',
    async (input) => {
      const root = await tempDir()
      await expect(resolveNotePath(root, input)).rejects.toMatchObject({ code: 'policy_denied' })
    },
  )

  it('allows the internal folder when asked, and leaves look-alike names alone', async () => {
    const root = await tempDir()
    expect((await resolveNotePath(root, '.Brain/brain.json', true)).rel).toBe('.Brain/brain.json')
    expect((await resolveNotePath(root, '.brainstorm/x.md')).rel).toBe('.brainstorm/x.md')
    expect((await resolveNotePath(root, 'Notes/.brain/x.md')).rel).toBe('Notes/.brain/x.md')
  })
})
