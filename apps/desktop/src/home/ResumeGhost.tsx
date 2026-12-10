export const RESUME_GHOST_ID = 'resume-ghost'

export interface Resume {
  /** `“Fix the drag handler” · 2h` */
  readonly label: string
  readonly onResume: () => void
}

/** A dim hint at the right of the empty composer: Tab opens the latest chat. Typing hides it. */
export function ResumeGhost({ label }: { readonly label: string }) {
  return (
    <span class="resume-ghost" id={RESUME_GHOST_ID}>
      <kbd>Tab</kbd>
      <span class="resume-text">{`resume ${label}`}</span>
    </span>
  )
}
