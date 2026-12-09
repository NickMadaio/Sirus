/**
 * Group SSE lines into events and yield each event's data. Per the SSE spec,
 * the `data:` fields of one event are joined with "\n", and a blank line ends
 * the event. Comments and other fields are ignored; one leading space after
 * the colon is dropped. A last event without a closing blank line still counts.
 */
export async function* sseEvents(lines: AsyncIterable<string>): AsyncGenerator<string> {
  let fields: readonly string[] = []
  for await (const line of lines) {
    if (line === '') {
      if (fields.length > 0) yield fields.join('\n')
      fields = []
      continue
    }
    if (line === 'data' || line.startsWith('data:')) {
      const value = line.slice(5)
      fields = [...fields, value.startsWith(' ') ? value.slice(1) : value]
    }
  }
  if (fields.length > 0) yield fields.join('\n')
}
