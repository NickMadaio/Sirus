import { useEffect, useId, useRef } from 'preact/hooks'

interface Props {
  readonly title: string
  readonly body: string
  readonly confirmLabel: string
  readonly cancelLabel?: string
  /** The confirm button is the destructive one. */
  readonly danger?: boolean
  /** Inline style from the caller: where the popover sits (it is fixed to the window). */
  readonly style?: string | undefined
  /** Shown under the body, announced at once: the last attempt failed. */
  readonly error?: string | undefined
  readonly onConfirm: () => void
  /** `restoreFocus` is false when the user clicked or tabbed elsewhere: focus is already going there. */
  readonly onCancel: (restoreFocus?: boolean) => void
}

/**
 * A small confirmation anchored by its caller. Focus starts on Cancel, Escape and a press outside
 * cancel, and Tab leaving the popover cancels too.
 */
export function ConfirmPopover(props: Props) {
  const root = useRef<HTMLDivElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const bodyId = useId()
  const { onCancel } = props

  useEffect(() => {
    cancel.current?.focus()
    const outside = (event: Event): void => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) {
        onCancel(false)
      }
    }
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
    }
  }, [])

  return (
    <div
      ref={root}
      class="confirm"
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      style={props.style}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        event.preventDefault()
        onCancel(true)
      }}
      onFocusOut={(event) => {
        const next = event.relatedTarget
        if (next instanceof Node && root.current?.contains(next) !== true) onCancel(false)
      }}
    >
      <p class="confirm-title" id={titleId}>
        {props.title}
      </p>
      <p class="confirm-body" id={bodyId}>
        {props.body}
      </p>
      {props.error !== undefined && (
        <p class="confirm-error" role="alert">
          {props.error}
        </p>
      )}
      <div class="confirm-actions">
        <button
          type="button"
          class="pill pill-quiet"
          ref={cancel}
          onClick={() => {
            onCancel(true)
          }}
        >
          {props.cancelLabel ?? 'Cancel'}
        </button>
        <button
          type="button"
          class={props.danger === true ? 'pill pill-red pill-danger' : 'pill pill-quiet'}
          onClick={props.onConfirm}
        >
          {props.confirmLabel}
        </button>
      </div>
    </div>
  )
}
