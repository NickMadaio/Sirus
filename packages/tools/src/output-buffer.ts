/** Keeps the head and tail of a stream within a byte budget, dropping the middle. */
export interface OutputBuffer {
  push(chunk: Buffer): void
  render(): { readonly text: string; readonly omittedBytes: number }
}

export function createOutputBuffer(maxBytes: number): OutputBuffer {
  const half = Math.max(1, Math.floor(maxBytes / 2))
  const head: Buffer[] = []
  let headBytes = 0
  let tail: Buffer = Buffer.alloc(0)
  let omitted = 0
  return {
    push(chunk) {
      let rest = chunk
      if (headBytes < half) {
        const take = rest.subarray(0, half - headBytes)
        head.push(take)
        headBytes += take.length
        rest = rest.subarray(take.length)
      }
      if (rest.length === 0) return
      const combined = Buffer.concat([tail, rest])
      const overflow = Math.max(0, combined.length - half)
      omitted += overflow
      tail = combined.subarray(overflow)
    },
    render() {
      const text = `${Buffer.concat(head).toString('utf8')}${omitted > 0 ? `\n[... ${omitted} bytes omitted ...]\n` : ''}${tail.toString('utf8')}`
      return { text, omittedBytes: omitted }
    },
  }
}
