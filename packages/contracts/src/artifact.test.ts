import { describe, expect, it } from 'vitest'
import { ARTIFACT_KINDS, ArtifactSchema, SourceSchema } from './artifact.js'

describe('ArtifactSchema', () => {
  it.each([
    { id: 'a1', kind: 'file', title: 'report.md', location: 'out/report.md' },
    { id: 'a2', kind: 'diff', title: 'Fix typo', content: '- teh\n+ the', stepId: 's2' },
    { id: 'a3', kind: 'link', title: 'Docs', location: 'https://example.com/docs' },
    {
      id: 'a4',
      kind: 'screenshot',
      title: 'Login page',
      location: 'shots/1.png',
      mimeType: 'image/png',
    },
  ])('accepts a $kind artifact', (artifact) => {
    expect(ArtifactSchema.parse(artifact)).toEqual(artifact)
  })

  it('lists the artifact kinds', () => {
    expect(ARTIFACT_KINDS).toEqual(['file', 'diff', 'table', 'link', 'screenshot'])
  })

  it('needs a location or inline content', () => {
    expect(ArtifactSchema.safeParse({ id: 'a1', kind: 'table', title: 't' }).success).toBe(false)
  })
})

describe('SourceSchema', () => {
  it('accepts a numbered source tied to a tool call', () => {
    const source = {
      n: 1,
      title: 'Pricing',
      location: 'https://example.com/p',
      kind: 'web',
      callId: 'call_3',
    }
    expect(SourceSchema.parse(source)).toEqual(source)
  })

  it('numbers sources from 1', () => {
    expect(SourceSchema.safeParse({ n: 0, title: 't', location: 'x', kind: 'file' }).success).toBe(
      false,
    )
  })
})
