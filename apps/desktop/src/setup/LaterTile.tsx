import type { ComponentChildren } from 'preact'

/** A tile for something that is not available yet: it shows what it will be, and a "Later" tag. */
export function LaterTile({
  icon,
  title,
  sub,
}: {
  readonly icon: ComponentChildren
  readonly title: string
  readonly sub: string
}) {
  return (
    <div class="pill-card is-disabled" aria-disabled="true">
      <span class="pill-card-icon">{icon}</span>
      <span class="pill-card-text">
        <span class="pill-card-title">{title}</span>
        <span class="pill-card-sub">{sub}</span>
      </span>
      <span class="setup-tag">Later</span>
    </div>
  )
}
