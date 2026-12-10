import type { SystemMemory } from '@sirus/app-api'
import { formatBytes } from '../../state/selectors.js'
import { memoryBar, memoryHeadline } from '../memory-view.js'

interface LegendProps {
  readonly kind: 'sirus' | 'other' | 'free'
  readonly label: string
  readonly bytes: number
}

function LegendItem({ kind, label, bytes }: LegendProps) {
  return (
    <li>
      <span class={`mem-dot mem-${kind}`} aria-hidden="true" />
      <span class="mem-name">{label}</span>
      <span class="mem-val">{formatBytes(bytes)}</span>
    </li>
  )
}

/** One bar for the machine's RAM: SIRUS's models, other apps' models, and what is free. */
export function MemoryBar({ memory }: { readonly memory: SystemMemory }) {
  const bar = memoryBar(memory)
  return (
    <div class="mem">
      <p class="mem-head">
        <strong>{memoryHeadline(memory)}</strong>
        <span>Memory</span>
      </p>
      <div
        class="mem-bar"
        role="img"
        aria-label={`Memory: SIRUS ${String(bar.sirusPct)} percent, other apps ${String(bar.otherPct)} percent, free ${String(bar.freePct)} percent`}
      >
        <span class="mem-seg mem-sirus" style={{ width: `${String(bar.sirusPct)}%` }} />
        <span class="mem-seg mem-other" style={{ width: `${String(bar.otherPct)}%` }} />
        <span class="mem-seg mem-free" style={{ width: `${String(bar.freePct)}%` }} />
      </div>
      <ul class="mem-legend">
        <LegendItem kind="sirus" label="SIRUS" bytes={memory.sirusBytes} />
        <LegendItem kind="other" label="Other apps" bytes={memory.otherBytes} />
        <LegendItem kind="free" label="Free" bytes={memory.availableBytes} />
      </ul>
    </div>
  )
}
