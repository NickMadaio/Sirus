interface Props {
  /** Closing was asked for with edits still unsaved. */
  readonly confirmingDiscard: boolean
  readonly onReset: () => void
  readonly onSave: () => void
  readonly onDiscardAndClose: () => void
  readonly onKeepEditing: () => void
}

/** The bar that appears once there are unsaved edits. */
export function SettingsSaveBar(props: Props) {
  if (props.confirmingDiscard) {
    return (
      <div class="s-savebar" role="alertdialog" aria-label="Discard changes?">
        <span>Discard changes?</span>
        <button type="button" class="pill pill-quiet" onClick={props.onKeepEditing}>
          Keep editing
        </button>
        <button type="button" class="pill pill-red pill-danger" onClick={props.onDiscardAndClose}>
          Discard
        </button>
      </div>
    )
  }
  return (
    <div class="s-savebar" role="status">
      <span>Unsaved changes</span>
      <button type="button" class="pill pill-quiet" onClick={props.onReset}>
        Discard
      </button>
      <button type="button" class="pill pill-accent" onClick={props.onSave}>
        Save
      </button>
    </div>
  )
}
