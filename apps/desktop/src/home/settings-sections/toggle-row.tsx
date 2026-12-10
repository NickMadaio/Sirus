import { useId } from 'preact/hooks'

interface Props {
  readonly label: string
  readonly hint?: string | undefined
  readonly on: boolean
  readonly disabled?: boolean
  readonly onChange: (on: boolean) => void
}

/** A switch with its name and a dim line of what it does; the whole row is the hit area. */
export function ToggleRow({ label, hint, on, disabled = false, onChange }: Props) {
  const hintId = useId()
  return (
    <div
      class={disabled ? 's-toggle is-disabled' : 's-toggle'}
      onClick={() => {
        if (!disabled) onChange(!on)
      }}
    >
      <div class="s-toggle-text">
        <span class="s-toggle-title">{label}</span>
        {hint !== undefined && (
          <small class="s-toggle-hint" id={hintId}>
            {hint}
          </small>
        )}
      </div>
      <button
        type="button"
        role="switch"
        class={on ? 'switch switch-on s-toggle-switch' : 'switch s-toggle-switch'}
        aria-checked={on}
        aria-label={label}
        {...(hint === undefined ? {} : { 'aria-describedby': hintId })}
        disabled={disabled}
      />
    </div>
  )
}
