interface Props {
  /** Closing was asked for with edits still unsaved. */
  readonly confirmingDiscard: boolean
  readonly onReset: () => void
  readonly onSave: () => void
  readonly onDiscardAndClose: () => void
  readonly onKeepEditing: () => void
  /** Why the last Save did not go through. */
  readonly error?: string | null
  /** A Save is on its way. */
  readonly saving?: boolean
}

/** The bar that appears once there are unsaved edits. */
export function SettingsSaveBar(props: Props) {
  const bar = props.confirmingDiscard ? (
    <div class="s-savebar" role="alertdialog" aria-label="Discard changes?">
      <span>Discard changes?</span>
      <button type="button" class="pill pill-quiet" onClick={props.onKeepEditing}>
        Keep editing
      </button>
      <button type="button" class="pill pill-red pill-danger" onClick={props.onDiscardAndClose}>
        Discard
      </button>
    </div>
  ) : (
    <div class="s-savebar" role="status">
      <span>Unsaved changes</span>
      <button type="button" class="pill pill-quiet" onClick={props.onReset}>
        Discard
      </button>
      <button type="button" class="pill pill-accent" disabled={props.saving} onClick={props.onSave}>
        {props.saving === true ? 'Saving…' : 'Save'}
      </button>
    </div>
  )
  return (
    <div class="s-savedock">
      {props.error != null && props.error !== '' && (
        <p class="s-saveerror" role="alert">
          {props.error}
        </p>
      )}
      {bar}
    </div>
  )
}
