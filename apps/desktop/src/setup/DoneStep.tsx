/** Step 6: the question SIRUS will research when the user presses Try it. */
export function DoneStep({ question }: { readonly question: string }) {
  return (
    <>
      <p>SIRUS will research this and show its steps, sources and answer:</p>
      <blockquote class="setup-quote">{question}</blockquote>
      <p class="setup-note">
        It uses a model that is already loaded. If none is, SIRUS will ask before loading one.
      </p>
    </>
  )
}
