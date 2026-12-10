import type { SystemMemory } from '@sirus/app-api'
import { memoryBar, memorySummary } from '../memory-view.js'

/** One bar for the machine's RAM: SIRUS's models, other apps' models, and what is free. */
export function MemoryBar({ memory }: { readonly memory: SystemMemory }) {
  const bar = memoryBar(memory)
  return (
    <div class="mem">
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
        <li>
          <span class="mem-dot mem-sirus" aria-hidden="true" />
          SIRUS
        </li>
        <li>
          <span class="mem-dot mem-other" aria-hidden="true" />
          Other apps
        </li>
        <li>
          <span class="mem-dot mem-free" aria-hidden="true" />
          Free
        </li>
      </ul>
      <small class="mem-text">{memorySummary(memory)}</small>
    </div>
  )
}
