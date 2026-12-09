/** The wait before anything has happened: a shimmering label and three breathing dots. */
export function Thinking({ label = 'Thinking' }: { readonly label?: string }) {
  return (
    <p class="thinking" role="status">
      <span class="shimmer">{label}</span>
      <span class="thinking-dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </p>
  )
}
