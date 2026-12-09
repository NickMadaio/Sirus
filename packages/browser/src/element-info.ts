import { z } from 'zod'

/** What the page says about one element, as far as approvals and refusals care. */
export const ElementInfoSchema = z.object({
  tag: z.string(),
  type: z.string(),
  role: z.string(),
  autocomplete: z.string(),
  disabled: z.boolean(),
  inForm: z.boolean(),
  dataMethod: z.string(),
  href: z.string().nullable(),
  editable: z.boolean(),
})

export type ElementInfo = z.infer<typeof ElementInfoSchema>

/** Runs in the page with `this` as the element. Returns plain data. */
export const DESCRIBE_FUNCTION = `function () {
  const el = this
  const attr = (name) => (el.getAttribute ? el.getAttribute(name) || '' : '')
  const link = el.closest ? el.closest('a') : null
  return {
    tag: (el.tagName || '').toLowerCase(),
    type: attr('type').toLowerCase(),
    role: attr('role').toLowerCase(),
    autocomplete: attr('autocomplete').toLowerCase(),
    disabled: Boolean(el.disabled),
    inForm: Boolean(el.form || (el.closest && el.closest('form'))),
    dataMethod: (link ? link.getAttribute('data-method') || link.getAttribute('data-turbo-method') || '' : '').toLowerCase(),
    href: link ? link.getAttribute('href') : null,
    editable: Boolean(el.isContentEditable),
  }
}`

/** Scroll the element into view, stop a link from opening a new tab, and say where it is. */
export const MEASURE_FUNCTION = `function () {
  this.scrollIntoView({ block: 'center', inline: 'center' })
  const link = this.closest ? this.closest('a[target]') : null
  if (link) link.target = '_self'
  const r = this.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }
}`

export const CLICK_FUNCTION = `function () { this.click(); return true }`

/** Put the cursor in the element and select what is there, so typing replaces it. */
export const FOCUS_FUNCTION = `function () {
  this.focus()
  if (typeof this.select === 'function') { try { this.select() } catch (e) { /* not selectable */ } }
  return true
}`

export const CLEAR_FUNCTION = `function () {
  this.focus()
  if ('value' in this) { this.value = ''; this.dispatchEvent(new Event('input', { bubbles: true })) }
  return true
}`

export const SELECT_FUNCTION = `function (wanted) {
  if ((this.tagName || '') !== 'SELECT') return { ok: false, reason: 'That element is not a drop-down list.' }
  const options = Array.from(this.options)
  const lower = String(wanted).toLowerCase()
  const match =
    options.find((o) => o.value === wanted) ||
    options.find((o) => o.text.trim() === wanted) ||
    options.find((o) => o.text.trim().toLowerCase() === lower)
  if (!match) return { ok: false, reason: 'No such option.', options: options.slice(0, 20).map((o) => o.text.trim()) }
  this.value = match.value
  this.dispatchEvent(new Event('input', { bubbles: true }))
  this.dispatchEvent(new Event('change', { bubbles: true }))
  return { ok: true, label: match.text.trim() }
}`

export const SelectResultSchema = z.union([
  z.object({ ok: z.literal(true), label: z.string() }),
  z.object({ ok: z.literal(false), reason: z.string(), options: z.array(z.string()).optional() }),
])

export const MeasureSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
})

const POST_METHODS: ReadonlySet<string> = new Set(['post', 'put', 'patch', 'delete'])

/** Why clicking this sends something (a form, a POST-style link), or undefined for plain clicks. */
export function submitReason(info: ElementInfo): string | undefined {
  const type = info.type
  if (info.tag === 'button' && (type === '' || type === 'submit') && info.inForm) {
    return 'a submit button'
  }
  if (info.tag === 'input' && (type === 'submit' || type === 'image')) return 'a submit button'
  if (POST_METHODS.has(info.dataMethod)) return 'a link that sends data'
  if (info.href?.trim().toLowerCase().startsWith('javascript:') === true) {
    return 'a link that runs a script'
  }
  return undefined
}

/** True for fields SIRUS never types into: passwords, one-time codes and files. */
export function isSecretField(info: ElementInfo): boolean {
  return (
    info.type === 'password' ||
    info.type === 'file' ||
    info.autocomplete.includes('password') ||
    info.autocomplete === 'one-time-code'
  )
}
