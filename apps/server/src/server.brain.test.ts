import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AppApiError } from '@sirus/app-api'
import { createBrain } from '@sirus/memory'
import { startTestServer, type TestServer } from './testing/harness.js'

let t: TestServer | undefined
afterEach(async () => {
  await t?.stop()
  t = undefined
})
const server = (): TestServer => {
  if (t === undefined) throw new Error('server not started')
  return t
}

/** A real brain in a temp folder, chosen in the test server's settings. */
async function withBrain(files: Readonly<Record<string, string>>): Promise<string> {
  const base = await mkdtemp(join(tmpdir(), 'sirus-brain-api-'))
  const { brain } = await createBrain(join(base, 'Brain'), {
    locatorFile: join(base, 'locator.json'),
  })
  for (const [rel, text] of Object.entries(files)) {
    await mkdir(join(brain.root, rel, '..'), { recursive: true })
    await writeFile(join(brain.root, rel), text)
  }
  await server().store.save({ ...(await server().store.load()), brainPath: brain.root })
  return brain.root
}

describe('brain routes', () => {
  it('says no brain is set up when there is none, and refuses the rest with 409', async () => {
    t = await startTestServer()
    const info = await server().client.brain.info()
    expect(info.available).toBe(false)
    const error = await server()
      .client.brain.notes()
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AppApiError)
    expect((error as AppApiError).status).toBe(409)
  })

  it('says why a saved path is not a brain', async () => {
    t = await startTestServer()
    const empty = await mkdtemp(join(tmpdir(), 'sirus-not-a-brain-'))
    await server().store.save({ ...(await server().store.load()), brainPath: empty })
    const info = await server().client.brain.info()
    expect(info).toMatchObject({ available: false, path: empty })
  })

  it('gives the summary, the list, search, a note and its backlinks', async () => {
    t = await startTestServer()
    const root = await withBrain({
      'Projects/Alpha.md': '---\ntags: [work]\n---\n# Alpha\nPlans for [[Beta]].',
      'Inbox/Beta.md': '# Beta\nThe tomato note.',
    })
    const { brain } = server().client
    const info = await brain.info()
    expect(info).toMatchObject({ available: true, path: root, readOnly: false })
    expect(info.available && info.noteCount).toBe(4)
    const list = await brain.notes()
    expect(list.notes.map((n) => n.path)).toEqual(
      expect.arrayContaining(['Projects/Alpha.md', 'Inbox/Beta.md']),
    )
    expect((await brain.notes({ q: 'tomato' })).notes[0]?.path).toBe('Inbox/Beta.md')
    expect((await brain.notes({ limit: 1 })).notes).toHaveLength(1)
    const note = await brain.note('Projects/Alpha.md')
    expect(note).toMatchObject({ title: 'Alpha', tags: ['work'] })
    expect(note.links).toEqual([{ target: 'beta', path: 'Inbox/Beta.md' }])
    expect((await brain.backlinks('Inbox/Beta.md')).notes.map((n) => n.path)).toEqual([
      'Projects/Alpha.md',
    ])
  })

  it('answers 404 for a missing note and 403 for a path outside the brain', async () => {
    t = await startTestServer()
    const root = await withBrain({ 'a.md': '# A' })
    await writeFile(join(root, '..', 'outside.md'), '# Outside')
    await symlink(join(root, '..', 'outside.md'), join(root, 'link.md'))
    const status = async (path: string): Promise<number> =>
      (await server().request(`/api/brain/note?path=${encodeURIComponent(path)}`)).status
    expect(await status('missing.md')).toBe(404)
    expect(await status('../outside.md')).toBe(403)
    expect(await status('/etc/passwd')).toBe(403)
    expect(await status('.brain/brain.json')).toBe(403)
    expect(await status('link.md')).toBe(403)
    expect(
      (await server().request(`/api/brain/backlinks?path=${encodeURIComponent('../x.md')}`)).status,
    ).toBe(403)
  })

  it('needs the token and has no write methods', async () => {
    t = await startTestServer()
    expect((await fetch(`${server().base}/api/brain`)).status).toBe(401)
    expect((await server().request('/api/brain', { method: 'POST', body: '{}' })).status).toBe(405)
    expect((await server().request('/api/brain/note?path=')).status).toBe(400)
  })
})
