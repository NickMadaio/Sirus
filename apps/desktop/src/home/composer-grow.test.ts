// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { fitHeight, watchWidth } from './composer-grow.js'

function fakeField(scrollHeight: number): HTMLTextAreaElement {
  const element = document.createElement('textarea')
  vi.spyOn(element, 'scrollHeight', 'get').mockReturnValue(scrollHeight)
  return element
}

describe('fitHeight', () => {
  it('sizes the field to its content, capped at the maximum', () => {
    const short = fakeField(40)
    fitHeight(short, 180)
    expect(short.style.height).toBe('40px')
    const tall = fakeField(400)
    fitHeight(tall, 180)
    expect(tall.style.height).toBe('180px')
  })
})

describe('watchWidth', () => {
  it('refits only when the width changes, and stops when disposed', () => {
    let notify: (width: number) => void = () => undefined
    const observe = vi.fn((_el: Element, onWidth: (width: number) => void) => {
      notify = onWidth
      return () => {
        notify = () => undefined
      }
    })
    const refit = vi.fn()
    const stop = watchWidth(document.createElement('div'), refit, observe)
    notify(300)
    notify(300)
    notify(600)
    expect(refit).toHaveBeenCalledTimes(2)
    stop()
    notify(900)
    expect(refit).toHaveBeenCalledTimes(2)
  })
})
