import type { SetupStep, StartTurnBody } from '@sirus/app-api'
import { useEffect, useState } from 'preact/hooks'
import { chipFor } from '../state/selectors.js'
import type { Store } from '../state/store.js'
import { isRunning } from '../state/turn-view.js'
import { latestTurn } from '../state/thread.js'
import { BrainView } from '../brain/BrainView.js'
import { SetupFlow } from '../setup/SetupFlow.js'
import { StatusChip } from '../ui/StatusChip.js'
import { Composer } from './Composer.js'
import { SettingsSheet } from './SettingsSheet.js'
import { Sidebar, type SidebarView } from './Sidebar.js'
import { Thread } from './Thread.js'

/** The home window: sidebar, centred thread, composer. */
export function HomeApp({
  store,
  initialSession,
}: {
  readonly store: Store
  readonly initialSession?: string | null
}) {
  const [view, setView] = useState<SidebarView>('projects')
  const [sheet, setSheet] = useState(false)
  const [rerunSetup, setRerunSetup] = useState(false)
  const [setupAt, setSetupAt] = useState<SetupStep | undefined>(undefined)
  const [brainOpen, setBrainOpen] = useState(false)
  const selectedId = store.selectedId.value
  const session = store.sessions.value.find((s) => s.id === selectedId)
  const turns = (selectedId === null ? undefined : store.threads.value.get(selectedId)) ?? []
  const last = latestTurn(turns)
  const running = last !== null && isRunning(last)
  const settings = store.settings.value
  const chip = session === undefined ? null : chipFor(session.state)

  // A chat opened from elsewhere (a clicked notification) takes over the Brain view.
  useEffect(() => {
    setBrainOpen(false)
  }, [selectedId])

  useEffect(() => {
    void store.refresh().then(() => {
      if (initialSession !== undefined && initialSession !== null)
        void store.openSession(initialSession)
    })
    return store.connect()
  }, [store, initialSession])

  const send = async (body: StartTurnBody): Promise<void> => {
    const id = selectedId ?? (await store.newSession())?.id
    if (id !== undefined) await store.send(id, body)
  }

  const setupStatus = store.setup.value
  const showSetup = rerunSetup || setupStatus?.firstRunNeeded === true
  if (showSetup && setupStatus !== null) {
    const leave = async (): Promise<void> => {
      setRerunSetup(false)
      setSetupAt(undefined)
      await store.refresh()
    }
    return (
      <SetupFlow
        client={store.client}
        status={setupStatus}
        rerun={rerunSetup}
        {...(setupAt === undefined ? {} : { startAt: setupAt })}
        onExit={() => void leave()}
        onTryIt={(question) => {
          void leave()
            .then(() => store.newSession())
            .then((created) => {
              if (created !== null)
                return store.send(created.id, { text: question, skill: 'research' })
              return undefined
            })
        }}
      />
    )
  }

  return (
    <div class="home">
      <Sidebar
        projects={store.projectRows.value}
        sessions={store.sessions.value}
        needs={store.needsYouSessions.value}
        selectedId={selectedId}
        view={view}
        now={Date.now()}
        onView={setView}
        onSelect={(id) => {
          setBrainOpen(false)
          void store.openSession(id)
        }}
        onNew={(projectId) => {
          setBrainOpen(false)
          void store.newSession(projectId)
        }}
        brainOpen={brainOpen}
        onBrain={() => {
          setBrainOpen((open) => !open)
        }}
        onMove={(id, projectId) => void store.moveSession(id, projectId)}
        onSettings={() => {
          setSheet(true)
        }}
      />
      <div class="vline" aria-hidden="true" />
      <main class="main">
        <header class="topbar">
          <h1 class="topbar-title">{brainOpen ? 'Brain' : (session?.title ?? 'New chat')}</h1>
          {!brainOpen && chip !== null && <StatusChip chip={chip} />}
          {store.connection.value === 'reconnecting' && <span class="offline">Reconnecting</span>}
        </header>
        <div class="view" key={brainOpen ? 'brain' : 'chat'}>
          {brainOpen ? (
            <BrainView
              client={store.client.brain}
              onLocate={() => {
                setBrainOpen(false)
                setSetupAt('brain')
                setRerunSetup(true)
              }}
            />
          ) : (
            <>
              <Thread
                sessionId={selectedId}
                turns={turns}
                onAnswer={(turnId, body) => void store.answer(turnId, body)}
                onSuggest={(text) => void send({ text, skill: 'auto' })}
              />
              {store.error.value !== null && (
                <p class="toast" role="alert">
                  {store.error.value}
                </p>
              )}
              <Composer
                running={running}
                models={store.models.value}
                defaultModel={settings?.defaultModel}
                defaultOrchestrator={settings?.orchestrator ?? false}
                onSend={(body) => void send(body)}
                onStop={() => last !== null && void store.cancel(last.turnId)}
              />
            </>
          )}
        </div>
      </main>
      {sheet && settings !== null && (
        <SettingsSheet
          settings={settings}
          models={store.models.value}
          onSave={(next) => void store.saveSettings(next)}
          onRunSetup={() => {
            setSheet(false)
            setRerunSetup(true)
          }}
          onClose={() => {
            setSheet(false)
          }}
        />
      )}
    </div>
  )
}
