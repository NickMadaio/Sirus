import type { AppClient, SetupAccounts } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { ChoiceCard, ChoiceGrid, PrivacyNote } from '../home/settings-parts.js'
import { Monogram } from '../ui/Monogram.js'
import { Async } from './Async.js'
import { LaterTile } from './LaterTile.js'
import { messageOf, useAsync } from './use-async.js'

function Body({
  client,
  initial,
}: {
  readonly client: AppClient
  readonly initial: SetupAccounts
}) {
  const [accounts, setAccounts] = useState(initial)
  // What the switch shows right now. It moves on the click and goes back if saving fails, so it
  // never sits in a state the core does not have.
  const [xOn, setXOn] = useState(initial.x.enabled)
  const [problem, setProblem] = useState<string | null>(null)
  const toggle = (enabled: boolean): void => {
    setProblem(null)
    setXOn(enabled)
    client.setup.applyAccounts({ socialX: enabled }).then(
      (next) => {
        setAccounts(next)
        setXOn(next.x.enabled)
      },
      (error: unknown) => {
        setXOn(!enabled)
        setProblem(messageOf(error))
      },
    )
  }
  return (
    <>
      <ChoiceGrid>
        <ChoiceCard
          kind="checkbox"
          checked={xOn}
          onChange={toggle}
          icon={<Monogram letter="X" rgb="235 240 255" />}
          title="X (Twitter)"
          sub={accounts.x.note}
          label="Include X in social search"
        />
        <LaterTile
          icon={<Monogram letter="R" rgb="245 200 107" />}
          title="Reddit app (OAuth)"
          sub={accounts.reddit.note}
        />
        <LaterTile
          icon={<Monogram letter="C" rgb="214 196 255" />}
          title="Cloud models"
          sub={accounts.cloud.note}
        />
      </ChoiceGrid>
      <PrivacyNote>
        Nothing is signed in for you. Keys will live in your keychain, never in a file.
      </PrivacyNote>
      {problem !== null && (
        <p class="setup-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  )
}

/** Step 4: every account is off; X can be switched on, the rest are placeholders. */
export function AccountsStep({ client }: { readonly client: AppClient }) {
  const { state, reload } = useAsync(() => client.setup.accounts())
  return (
    <Async state={state} onRetry={reload}>
      {(data) => <Body client={client} initial={data} />}
    </Async>
  )
}
