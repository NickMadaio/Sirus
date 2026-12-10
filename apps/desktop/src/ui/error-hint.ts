const BY_CODE: Readonly<Record<string, { readonly title: string; readonly hint: string }>> = {
  provider_unreachable: { title: "Can't reach the model", hint: 'Start Ollama, then send again.' },
  model_not_found: {
    title: "That model isn't installed",
    hint: 'Pick another model or install this one.',
  },
  memory_insufficient: {
    title: 'Not enough memory for this model',
    hint: 'Close other apps or pick a smaller model.',
  },
  load_refused: {
    title: "That model isn't loaded",
    hint: 'Load it from the model list, or pick a model that is loaded.',
  },
  wont_fit: {
    title: "That model won't fit in memory",
    hint: 'Pick a smaller model, or close an app that holds one in memory.',
  },
  context_overflow: {
    title: "The model's context is too small",
    hint: 'Pick a model with a longer context, or start a new chat if this one is long.',
  },
  timeout: { title: 'The model took too long', hint: 'Try again, or pick a faster model.' },
}

/** A short headline for a failed turn, from its error code. */
export function errorTitle(code: string | undefined): string {
  return (code === undefined ? undefined : BY_CODE[code]?.title) ?? 'Something went wrong'
}

/** One short line that says what to do next. It never repeats the error itself. */
export function errorHint(code: string | undefined, recoverable: boolean | undefined): string {
  const known = code === undefined ? undefined : BY_CODE[code]?.hint
  if (known !== undefined) return known
  return recoverable === false ? 'Start a new chat to continue.' : 'Try again. Details has more.'
}
