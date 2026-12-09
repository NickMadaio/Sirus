// @vitest-environment happy-dom
import { cleanup } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it } from 'vitest'
import { boot } from './boot.js'

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
  document.body.className = ''
  delete window.__SIRUS__
})

const setUrl = (url: string): void => {
  ;(window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(url)
}

describe('boot', () => {
  it('does nothing without a mount point', async () => {
    await expect(boot(() => h('p', {}, 'x'))).resolves.toBeUndefined()
  })

  it('connects (the mock, with ?mock=1) and draws into #app', async () => {
    setUrl('http://localhost/index.html?mock=1&x=1')
    document.body.innerHTML = '<div id="app"></div>'
    let seen: { mock: boolean; x: string | null } | undefined
    await boot((store, params, mock) => {
      seen = { mock, x: params.get('x') }
      return h('p', {}, `hello ${String(store.sessions.value.length)}`)
    })
    expect(seen).toEqual({ mock: true, x: '1' })
    expect(document.querySelector('#app p')?.textContent).toBe('hello 0')
    expect(document.body.classList.contains('in-shell')).toBe(false)
  })

  it('marks the body when running inside the shell', async () => {
    setUrl('http://localhost/?mock=1')
    document.body.innerHTML = '<div id="app"></div>'
    window.__SIRUS__ = {}
    await boot(() => h('p', {}, 'x'))
    expect(document.body.classList.contains('in-shell')).toBe(true)
  })

  it('gives the mock a sample folder picker, without marking the body as the shell', async () => {
    setUrl('http://localhost/?mock=1')
    document.body.innerHTML = '<div id="app"></div>'
    await boot(() => h('p', {}, 'x'))
    expect(await window.__SIRUS__?.pickFolder?.()).toBe('/Users/you/Documents/Notes')
    expect(document.body.classList.contains('in-shell')).toBe(false)
  })
})
