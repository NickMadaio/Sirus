/**
 * Functions that run inside the page (sent as source text with `Runtime.callFunctionOn`), with
 * `this` as the element. They return plain data and never trust the page beyond that.
 */

/** What approvals and refusals need to know about an element. See `ElementInfoSchema`. */
export const DESCRIBE_FUNCTION = `function () {
  const el = this
  const attr = (node, name) => (node && node.getAttribute ? node.getAttribute(name) || '' : '')
  const clip = (value) => String(value || '').replace(/\\s+/g, ' ').trim().slice(0, 80)
  const TEXT_TYPES = ['', 'text', 'search', 'email', 'url', 'tel', 'number']
  const isText = (node) =>
    node.tagName === 'TEXTAREA' ||
    (node.tagName === 'INPUT' && TEXT_TYPES.includes(attr(node, 'type').toLowerCase()))
  const isSearchInput = (node) =>
    attr(node, 'type').toLowerCase() === 'search' || attr(node, 'role').toLowerCase() === 'searchbox'
  const link = el.closest ? el.closest('a') : null
  const form = el.form || (el.closest ? el.closest('form') : null)
  const tag = (el.tagName || '').toLowerCase()
  const type = attr(el, 'type').toLowerCase()
  const methodOf = (f) => (attr(el, 'formmethod') || attr(f, 'method') || 'get').toLowerCase()
  const actionOf = (f) => {
    try { return new URL(attr(el, 'formaction') || attr(f, 'action') || '', document.baseURI).href } catch (e) { return '' }
  }
  const labelOf = () => {
    if (attr(el, 'aria-label')) return clip(attr(el, 'aria-label'))
    if (el.labels && el.labels.length > 0) return clip(el.labels[0].textContent)
    if (tag === 'button' || tag === 'a') return clip(el.textContent)
    if (tag === 'input' && ['submit', 'button', 'image', 'reset'].includes(type)) return clip(attr(el, 'value') || attr(el, 'alt'))
    return clip(attr(el, 'placeholder') || attr(el, 'title'))
  }
  const texts = form ? Array.from(form.elements || []).filter(isText) : []
  const getForm = !form || (attr(form, 'method') || 'get').toLowerCase() === 'get'
  const searchForm = Boolean(form) && getForm && (texts.some(isSearchInput) || texts.length === 1)
  const onlyText = texts.length === 1 && texts[0] === el
  return {
    tag,
    type,
    role: attr(el, 'role').toLowerCase(),
    autocomplete: attr(el, 'autocomplete').toLowerCase(),
    disabled: Boolean(el.disabled),
    inForm: Boolean(form),
    dataMethod: (link ? attr(link, 'data-method') || attr(link, 'data-turbo-method') : '').toLowerCase(),
    href: link ? link.getAttribute('href') : null,
    linkUrl: link && typeof link.href === 'string' ? link.href : null,
    editable: Boolean(el.isContentEditable),
    name: clip(attr(el, 'name')),
    id: clip(el.id || attr(el, 'id')),
    ariaLabel: clip(attr(el, 'aria-label')),
    label: labelOf(),
    form: form ? { method: methodOf(form), action: actionOf(form) } : null,
    searchField: (isSearchInput(el) || onlyText) && getForm,
    searchForm,
  }
}`

/**
 * Where the keyboard focus really is: `document.activeElement`, followed into shadow roots.
 * Says whether that is this element, and describes it.
 */
export const ACTIVE_FUNCTION = `function () {
  const describe = ${DESCRIBE_FUNCTION}
  let active = document.activeElement
  while (active && active.shadowRoot && active.shadowRoot.activeElement) active = active.shadowRoot.activeElement
  if (!active) return { same: false, info: null }
  return { same: active === this, info: describe.call(active) }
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
