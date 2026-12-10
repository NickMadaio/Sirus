import type { ComponentChildren } from 'preact'
import { StarLit, StarOutline } from '../ui/icons-brand.js'
import { LockIcon } from '../ui/icons-settings.js'

interface CardProps {
  readonly title: string
  /** A short grey note at the right of the heading. */
  readonly hint?: string | undefined
  readonly blurb?: string | undefined
  readonly children: ComponentChildren
}

/** A rounded card: a heading, one line about it, then its controls. */
export function SettingsCard({ title, hint, blurb, children }: CardProps) {
  return (
    <section class="s-card">
      <div class="s-card-head">
        <h3>{title}</h3>
        {hint !== undefined && <span class="s-card-hint">{hint}</span>}
      </div>
      {blurb !== undefined && <p class="s-blurb">{blurb}</p>}
      {children}
    </section>
  )
}

interface ChoiceProps {
  readonly kind: 'checkbox' | 'radio'
  readonly name?: string
  readonly checked: boolean
  readonly onChange: (checked: boolean) => void
  readonly icon: ComponentChildren
  readonly title: string
  readonly sub?: string | undefined
  /** The name a screen reader hears, when the title alone is not enough. */
  readonly label?: string | undefined
  readonly disabled?: boolean
}

/** A large pill card for a choice: icon, name, a dim line, and a star that lights when it is on. */
export function ChoiceCard({
  kind,
  name,
  checked,
  onChange,
  icon,
  title,
  sub,
  label,
  disabled = false,
}: ChoiceProps) {
  return (
    <label
      class={[
        'pill-card',
        checked ? 'is-on' : '',
        kind === 'checkbox' ? 'is-check' : '',
        disabled ? 'is-disabled' : '',
      ]
        .filter((name) => name !== '')
        .join(' ')}
    >
      <input
        class="pill-card-input"
        type={kind}
        {...(name === undefined ? {} : { name })}
        checked={checked}
        disabled={disabled}
        {...(label === undefined ? {} : { 'aria-label': label })}
        onChange={(event) => {
          onChange(event.currentTarget.checked)
        }}
      />
      <span class="pill-card-icon">{icon}</span>
      <span class="pill-card-text">
        <span class="pill-card-title">{title}</span>
        {sub !== undefined && <span class="pill-card-sub">{sub}</span>}
      </span>
      <span class="pill-card-mark" aria-hidden="true">
        {checked ? <StarLit size={16} /> : <StarOutline size={16} />}
      </span>
    </label>
  )
}

export function ChoiceGrid({ children }: { readonly children: ComponentChildren }) {
  return <div class="pill-grid">{children}</div>
}

/** A small lock note under a section. */
export function PrivacyNote({ children }: { readonly children: ComponentChildren }) {
  return (
    <p class="s-privacy">
      <LockIcon size={12} />
      <span>{children}</span>
    </p>
  )
}

/** A labelled input with a one-line hint underneath. */
export function Field({
  label,
  hint,
  children,
}: {
  readonly label: string
  readonly hint?: string | undefined
  readonly children: ComponentChildren
}) {
  return (
    <label class="s-field">
      <span class="s-field-label">{label}</span>
      {children}
      {hint !== undefined && <small>{hint}</small>}
    </label>
  )
}
