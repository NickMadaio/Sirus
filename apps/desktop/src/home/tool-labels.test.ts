import { describe, expect, it } from 'vitest'
import type { ToolCardView } from '../state/turn-view.js'
import { doneTitle, sourceBadge } from './tool-labels.js'

const card = (name: string, args: Record<string, unknown> = {}): ToolCardView => ({
  kind: 'tool',
  callId: 'c',
  name,
  label: 'Working',
  args,
  status: 'ok',
})

describe('doneTitle', () => {
  it('words each awareness and memory tool as something done', () => {
    expect(doneTitle(card('front_app'))).toBe('Checked the front app')
    expect(doneTitle(card('running_apps'))).toBe('Listed open apps')
    expect(doneTitle(card('system_status'))).toBe('Checked your Mac')
    expect(doneTitle(card('look_at_screen'))).toBe('Looked at your screen')
    expect(doneTitle(card('read_note'))).toBe('Read a note')
    expect(doneTitle(card('remember'))).toBe('Saved to memory')
    expect(doneTitle(card('update_note'))).toBe('Edited a note')
  })

  it('words the skill tools, naming the skill that was used', () => {
    expect(doneTitle(card('use_skill', { name: 'commit-message' }))).toBe(
      'Used the “commit-message” skill',
    )
    expect(doneTitle(card('use_skill', {}))).toBe('Used a skill')
    expect(doneTitle(card('read_skill_file', { name: 'a', path: 'b.md' }))).toBe(
      'Read a skill file',
    )
    expect(doneTitle({ ...card('use_skill', { name: 'x' }), status: 'error' })).toBeNull()
  })

  it('names what was searched for, in curly quotes', () => {
    expect(doneTitle(card('find_files', { query: 'budget' }))).toBe('Searched files for “budget”')
    expect(doneTitle(card('recall', { query: 'deploy key' }))).toBe(
      'Searched memory for “deploy key”',
    )
  })

  it('falls back when the query is missing and cuts a long one', () => {
    expect(doneTitle(card('find_files'))).toBe('Searched files')
    expect(doneTitle(card('recall', { query: 7 }))).toBe('Searched memory')
    expect(doneTitle(card('recall', { query: 'q'.repeat(80) }))?.length).toBeLessThan(70)
  })

  it('has no title for other tools, or for a call that did not finish well', () => {
    expect(doneTitle(card('read_file'))).toBeNull()
    expect(doneTitle({ ...card('front_app'), status: 'running' })).toBeNull()
    expect(doneTitle({ ...card('front_app'), status: 'error' })).toBeNull()
  })
})

describe('doneTitle for the browser tools', () => {
  it('words each browser step as something done', () => {
    expect(doneTitle(card('browser_open', { url: 'https://www.acme.example/releases' }))).toBe(
      'Opened acme.example',
    )
    expect(doneTitle(card('browser_open', { url: 'not a url' }))).toBe('Opened a page')
    expect(doneTitle(card('browser_snapshot'))).toBe('Looked at the page')
    expect(doneTitle(card('browser_click', { ref: 'e4' }))).toBe('Clicked on the page')
    expect(doneTitle(card('browser_type', { ref: 'e2', text: 'secret' }))).toBe(
      'Typed into a field',
    )
    expect(doneTitle(card('browser_select', { ref: 'e3', value: 'Large' }))).toBe('Chose “Large”')
    expect(doneTitle(card('browser_select', { ref: 'e3' }))).toBe('Chose an option')
    expect(doneTitle(card('browser_back'))).toBe('Went back')
    expect(doneTitle(card('browser_read'))).toBe('Read the page')
    expect(doneTitle(card('browser_other'))).toBeNull()
  })

  it('never puts what was typed into the title', () => {
    expect(doneTitle(card('browser_type', { ref: 'e2', text: 'hunter2' }))).not.toContain('hunter2')
  })
})

describe('sourceBadge', () => {
  const search = (source: string | undefined, status: ToolCardView['status'] = 'ok') => ({
    ...card('web_search'),
    status,
    ...(source === undefined ? {} : { source }),
  })

  it('says who answered a search', () => {
    expect(sourceBadge(search('tavily-keyless'))).toBe('via Tavily')
    expect(sourceBadge(search('browser'))).toBe('via browser')
    expect(sourceBadge(search('ddg-instant'))).toBe('via DuckDuckGo')
    expect(sourceBadge(search('something-new'))).toBe('via something-new')
  })

  it('is absent without a source, for other tools and for failed searches', () => {
    expect(sourceBadge(search(undefined))).toBeNull()
    expect(sourceBadge(search('brave', 'error'))).toBeNull()
    expect(sourceBadge({ ...card('read_page'), source: 'brave' })).toBeNull()
  })
})
