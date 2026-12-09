const BY_CODE: Readonly<Record<string, string>> = {
  provider_unreachable: 'Check that Ollama is running, then send your message again.',
  model_not_found: 'Pick another model from the list, or pull this one in Ollama.',
  memory_insufficient: 'Try a smaller model, or close other apps to free up memory.',
  context_overflow: 'This chat has grown too long. Start a new chat to continue.',
  timeout: 'The model took too long. Send your message again.',
}

/** One calm line that says what to do next. It never repeats the error itself. */
export function errorHint(code: string | undefined, recoverable: boolean | undefined): string {
  const known = code === undefined ? undefined : BY_CODE[code]
  if (known !== undefined) return known
  return recoverable === false
    ? 'Start a new chat to continue.'
    : 'Send your message again. If it keeps failing, check the model in Settings.'
}
