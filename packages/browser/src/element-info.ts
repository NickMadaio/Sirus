import { z } from 'zod'

export {
  ACTIVE_FUNCTION,
  CLEAR_FUNCTION,
  CLICK_FUNCTION,
  DESCRIBE_FUNCTION,
  FOCUS_FUNCTION,
  MEASURE_FUNCTION,
  SELECT_FUNCTION,
} from './element-scripts.js'

/** What the page says about one element, as far as approvals and refusals care. */
export const ElementInfoSchema = z.object({
  tag: z.string(),
  type: z.string(),
  role: z.string(),
  autocomplete: z.string(),
  disabled: z.boolean(),
  inForm: z.boolean(),
  dataMethod: z.string(),
  /** The link's `href` as written. */
  href: z.string().nullable(),
  /** The link's address, resolved against the page. */
  linkUrl: z.string().nullable(),
  editable: z.boolean(),
  name: z.string(),
  id: z.string(),
  ariaLabel: z.string(),
  /** What a person would call the element: its label, text or placeholder. */
  label: z.string(),
  /** The form it belongs to: method and resolved action. */
  form: z.object({ method: z.string(), action: z.string() }).nullable(),
  /** A search box: type=search, role=searchbox, or the only text field of a GET form. */
  searchField: z.boolean(),
  /** A GET form with a search box in it. */
  searchForm: z.boolean(),
})

export type ElementInfo = z.infer<typeof ElementInfoSchema>

/** One kind of request the user allows: a method to a host. */
export interface SendScope {
  readonly method: string
  readonly host: string
}

/** What `ACTIVE_FUNCTION` returns. */
export const ActiveSchema = z.object({ same: z.boolean(), info: ElementInfoSchema.nullable() })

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
const BUTTON_INPUTS: ReadonlySet<string> = new Set(['submit', 'image', 'button', 'reset'])
const SECRET_NAME = /pass(word|code)?|pwd|otp|2fa|cvv|cvc|security.?code|card.?number|pin\b/i

const hostOf = (url: string): string | undefined => {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? parsed.hostname.toLowerCase()
      : undefined
  } catch {
    return undefined
  }
}

/** The method and host a form sends to, or undefined when its action is not a web address. */
export function formScope(form: ElementInfo['form']): SendScope | undefined {
  const host = form === null ? undefined : hostOf(form.action)
  return form === null || host === undefined
    ? undefined
    : { method: form.method.toUpperCase(), host }
}

/** For an element in a GET search form: the one navigation its search may make. */
export function searchScope(info: ElementInfo | undefined): SendScope | undefined {
  if (info?.searchForm !== true) return undefined
  const scope = formScope(info.form)
  return scope?.method === 'GET' ? scope : undefined
}

const site = (host: string): string => host.replace(/^www\./, '')

/** The same site: the same host, give or take `www.`, or one a subdomain of the other. */
export function sameSite(a: string | undefined, b: string | undefined): boolean {
  if (a === undefined || b === undefined) return false
  const [x, y] = [site(a), site(b)]
  return x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`)
}

const isSubmitButton = (info: ElementInfo): boolean =>
  info.inForm &&
  ((info.tag === 'button' && (info.type === '' || info.type === 'submit')) ||
    (info.tag === 'input' && (info.type === 'submit' || info.type === 'image')))

const isButton = (info: ElementInfo): boolean =>
  info.tag === 'button' ||
  (info.tag === 'input' && BUTTON_INPUTS.has(info.type)) ||
  info.role === 'button'

export type ClickClass =
  | { readonly kind: 'plain-link' }
  | { readonly kind: 'search'; readonly scope: SendScope }
  | { readonly kind: 'submit'; readonly scope: SendScope; readonly label: string }
  | { readonly kind: 'ask'; readonly what: string; readonly label: string }

function linkClass(info: ElementInfo, pageUrl: string | undefined): ClickClass {
  const ask = (what: string): ClickClass => ({ kind: 'ask', what, label: info.label })
  if (POST_METHODS.has(info.dataMethod)) return ask('a link that sends data')
  const written = (info.href ?? info.linkUrl ?? '').trim().toLowerCase()
  if (written.startsWith('javascript:')) return ask('a link that runs a script')
  const target = hostOf(info.linkUrl ?? '')
  if (target === undefined) return ask('an element the page runs a script for')
  if (sameSite(target, pageUrl === undefined ? undefined : hostOf(pageUrl))) {
    return { kind: 'plain-link' }
  }
  return ask(`a link to another site (${target})`)
}

/**
 * What a click on this element is, for approvals. Only a plain link within the site, and the
 * submit button of a GET search form, go without asking; any other button or clickable element
 * asks, and a form's button names where the form sends.
 */
export function classifyClick(info: ElementInfo, pageUrl: string | undefined): ClickClass {
  if (isSubmitButton(info)) {
    const search = searchScope(info)
    if (search !== undefined) return { kind: 'search', scope: search }
    const scope = formScope(info.form)
    if (scope !== undefined) return { kind: 'submit', scope, label: info.label }
    return { kind: 'ask', what: 'a submit button', label: info.label }
  }
  if (isButton(info)) return { kind: 'ask', what: 'a button', label: info.label }
  if (info.linkUrl !== null || info.href !== null) return linkClass(info, pageUrl)
  return { kind: 'ask', what: 'an element the page runs a script for', label: info.label }
}

const secretAutocomplete = (value: string): boolean =>
  value
    .split(/\s+/)
    .some(
      (token) => token.includes('password') || token === 'one-time-code' || token.startsWith('cc-'),
    )

/**
 * True for fields SIRUS never types into: passwords, one-time and security codes, card
 * details, PINs and files, judged by type, autocomplete, and the field's name, id and labels.
 */
export function isSecretField(info: ElementInfo): boolean {
  if (info.type === 'password' || info.type === 'file') return true
  if (secretAutocomplete(info.autocomplete)) return true
  return [info.name, info.id, info.ariaLabel, info.label].some((text) => SECRET_NAME.test(text))
}
