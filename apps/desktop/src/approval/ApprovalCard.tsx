import type { AnswerBody } from '@sirus/app-api'
import type { ApprovalItem, ApprovalRequest, PermissionMode } from '@sirus/contracts'
import { useState } from 'preact/hooks'
import { DiffView } from './DiffView.js'
import { modeInfo, offeredModes } from '../home/permission-modes.js'
import { approvalText, approveAll, approveSome, denyAll } from './answers.js'

/** Lets a card offer to switch the chat to a mode that would not have asked. */
export interface ModeHint {
  readonly current: PermissionMode
  readonly onSwitch: (mode: PermissionMode) => void
}

interface Props {
  readonly request: ApprovalRequest
  readonly onAnswer: (body: AnswerBody) => void
  readonly modeHint?: ModeHint | undefined
}

function SwitchLine({
  request,
  hint,
}: {
  readonly request: ApprovalRequest
  readonly hint: ModeHint
}) {
  const modes = offeredModes(request.runsIn, hint.current)
  if (modes.length === 0) return null
  return (
    <p class="ask-switch">
      Tired of asks like this? Switch to{' '}
      {modes.map((mode, index) => (
        <span key={mode}>
          {index > 0 && ' / '}
          <button
            type="button"
            class="ask-switch-btn"
            onClick={() => {
              hint.onSwitch(mode)
            }}
          >
            {modeInfo(mode).label}
          </button>
        </span>
      ))}
    </p>
  )
}

function Item({
  item,
  index,
  picking,
  checked,
  onToggle,
}: {
  readonly item: ApprovalItem
  readonly index: number
  readonly picking: boolean
  readonly checked: boolean
  readonly onToggle: () => void
}) {
  return (
    <li class="ask-item">
      <span class="ask-num">{index + 1}</span>
      <span class={`risk-dot risk-${item.risk}`} role="img" aria-label={`${item.risk} risk`} />
      <span class="ask-label">
        {item.label}
        {item.detail !== undefined && <small>{item.detail}</small>}
      </span>
      {picking && (
        <input
          type="checkbox"
          class="ask-check"
          checked={checked}
          onChange={onToggle}
          aria-label={`Approve ${item.label}`}
        />
      )}
      {item.diff !== undefined && <DiffView diff={item.diff} />}
    </li>
  )
}

/** A small Dot-style permission card: at most three buttons, plus a free-text reply. */
export function ApprovalCard({ request, onAnswer, modeHint }: Props) {
  const ids = request.items.map((item) => item.id)
  const [picking, setPicking] = useState(false)
  const [chosen, setChosen] = useState<readonly string[]>(ids)
  const [reply, setReply] = useState('')

  const toggle = (id: string): void => {
    setChosen((current) =>
      current.includes(id) ? current.filter((c) => c !== id) : [...current, id],
    )
  }
  const sendReply = (): void => {
    const body = approvalText(request.id, reply)
    if (body !== null) {
      onAnswer(body)
      setReply('')
    }
  }

  return (
    <section class="card ask ask-approval" aria-label={`Approval needed: ${request.title}`}>
      <div class="kicker kicker-warn">
        <span class="dot dot-warn" /> Needs your OK
      </div>
      <h3 class="ask-title">{request.title}</h3>
      {request.summary !== '' && <p class="ask-summary">{request.summary}</p>}
      <ol class="ask-items">
        {request.items.map((item, index) => (
          <Item
            key={item.id}
            item={item}
            index={index}
            picking={picking}
            checked={chosen.includes(item.id)}
            onToggle={() => {
              toggle(item.id)
            }}
          />
        ))}
      </ol>
      <div class="ask-actions">
        {picking ? (
          <button
            type="button"
            class="pill pill-accent"
            onClick={() => {
              onAnswer(approveSome(request.id, ids, chosen))
            }}
          >
            Approve selected ({chosen.length})
          </button>
        ) : (
          <button
            type="button"
            class="pill pill-accent"
            onClick={() => {
              onAnswer(approveAll(request.id))
            }}
          >
            Approve all
          </button>
        )}
        <button
          type="button"
          class="pill pill-red"
          onClick={() => {
            onAnswer(denyAll(request.id))
          }}
        >
          Deny
        </button>
        <button
          type="button"
          class="pill pill-quiet"
          aria-expanded={picking}
          onClick={() => {
            setPicking((value) => !value)
          }}
        >
          Options
        </button>
      </div>
      <form
        class="ask-reply"
        onSubmit={(event) => {
          event.preventDefault()
          sendReply()
        }}
      >
        <input
          type="text"
          value={reply}
          placeholder="Or reply: no, only these two"
          aria-label="Reply in your own words"
          onInput={(event) => {
            setReply(event.currentTarget.value)
          }}
        />
        <button type="submit" class="mini" disabled={reply.trim() === ''}>
          Send
        </button>
      </form>
      {modeHint !== undefined && <SwitchLine request={request} hint={modeHint} />}
    </section>
  )
}
