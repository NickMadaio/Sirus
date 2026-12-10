import type { ProjectSummary, SetupStep, StartTurnBody } from '@sirus/app-api'
import { useEffect, useState } from 'preact/hooks'
import { chipFor, sessionRunning } from '../state/selectors.js'
import type { Store } from '../state/store.js'
import { GENERAL_PROJECT_ID } from '../state/projects.js'
import { isRunning } from '../state/turn-view.js'
import { latestTurn } from '../state/thread.js'
import { BrainView } from '../brain/BrainView.js'
import { SetupFlow } from '../setup/SetupFlow.js'
import { StatusChip } from '../ui/StatusChip.js'
import { HeaderChatActions } from './chat-actions-menu.js'
import { Composer } from './Composer.js'
import { PlanStart, planAwaitsStart } from './plan-start.js'
import { latestSessionOf, mostRecentSession, resumeLabel } from './recent-session.js'
import { folderAdder } from './add-first-folder.js'
import { FolderChip } from './folder-chip.js'
import { NeedsView } from './NeedsView.js'
import { originOf, type SettingsOrigin } from './settings-motion.js'
import { SettingsPage } from './settings-page.js'
import { useOrchestratorSwitch } from './use-orchestrator-switch.js'
import type {
  ModelsApi,
  PermissionsApi,
  ScreenApi,
  SkillsApi,
  WebApi,
} from './settings-sections/types.js'
import { Sidebar, type SidebarView } from './Sidebar.js'
import { Thread } from './Thread.js'

/** Put the cursor in the composer once the draft screen has rendered. */
function focusComposer(): void {
  setTimeout(() => {
    document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
  }, 0)
}

/** The folder of the project with this id, or null when it is not known yet. */
export function chatFolder(projects: readonly ProjectSummary[], projectId: string): string | null {
  return projects.find((project) => project.id === projectId)?.folder ?? null
}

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
  const [settingsOrigin, setSettingsOrigin] = useState<SettingsOrigin | null>(null)
  const [rerunSetup, setRerunSetup] = useState(false)
  const [setupAt, setSetupAt] = useState<SetupStep | undefined>(undefined)
  const [brainOpen, setBrainOpen] = useState(false)
  const selectedId = store.selectedId.value
  const session = store.sessions.value.find((s) => s.id === selectedId)
  const turns = (selectedId === null ? undefined : store.threads.value.get(selectedId)) ?? []
  const last = latestTurn(turns)
  const running = last !== null && isRunning(last)
  const settings = store.settings.value
  const folder = chatFolder(
    store.projectRows.value,
    session?.projectId ?? store.draftProjectId.value ?? GENERAL_PROJECT_ID,
  )
  const projectId = session?.projectId ?? store.draftProjectId.value ?? GENERAL_PROJECT_ID
  const loadSkills = (id?: string) => store.client.skills(id)
  const skillsApi: SkillsApi = {
    list: (id) => store.client.skills(id),
    create: (body) => store.client.createSkill(body),
    projects: store.projectRows.value.map(({ id, name }) => ({ id, name })),
  }
  const webApi: WebApi = {
    browser: store.browser.value,
    searchTools: store.searchTools.value,
    client: store.client,
    refresh: () => store.refreshWeb(),
  }
  const modelsApi: ModelsApi = {
    memory: store.memory.value,
    refresh: () => store.refreshMemory(),
    load: (model) => store.loadModel(model),
    unload: (model, confirmed) => store.unloadModel(model, confirmed),
  }
  const screenApi: ScreenApi = {
    access: () => store.client.screenAccess(),
    request: () => store.client.requestScreenAccess(),
  }
  const permissionsApi: PermissionsApi = {
    check: () => store.client.computerPermissions(),
    request: (kind) => store.client.requestComputerPermission(kind),
    reset: () => store.client.resetComputerPermissions(),
  }
  const orchestratorSwitch = useOrchestratorSwitch(store, sheet)
  const mode = store.currentMode()
  const planFor = planAwaitsStart(last, mode) ? selectedId : null
  const chip = session === undefined ? null : chipFor(session.state)

  // A chat opened from elsewhere (a clicked notification) takes over the Brain view.
  useEffect(() => {
    setBrainOpen(false)
    if (selectedId !== null) setView('projects')
  }, [selectedId])

  useEffect(() => {
    void store.refresh().then(() => {
      if (initialSession !== undefined && initialSession !== null)
        void store.openSession(initialSession)
    })
    return store.connect()
  }, [store, initialSession])

  const startIn = (id?: string): void => {
    setBrainOpen(false)
    setView('projects')
    store.startDraft(id)
    focusComposer()
  }
  const openProject = (id: string, newChat: boolean): void => {
    const latest = newChat ? null : latestSessionOf(store.sessions.value, id)
    if (latest === null) startIn(id)
    else void store.openSession(latest.id)
  }
  const addFolder = folderAdder(
    (body) => store.createProject(body),
    (id) => {
      startIn(id)
    },
  )
  const recent = selectedId === null ? mostRecentSession(store.sessions.value) : null
  const resume =
    recent === null
      ? undefined
      : {
          label: resumeLabel(recent, Date.now()),
          onResume: () => void store.openSession(recent.id),
        }

  const send = async (body: StartTurnBody): Promise<boolean> => {
    const projectId = store.draftProjectId.value ?? undefined
    const id = selectedId ?? (await store.newSession(projectId))?.id
    return id === undefined ? false : store.send(id, body)
  }

  const needsOpen = view === 'needs'
  const title = brainOpen ? 'Brain' : needsOpen ? 'Waiting on you' : (session?.title ?? 'New chat')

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
        onView={(next) => {
          setBrainOpen(false)
          setView(next)
        }}
        onSelect={(id) => {
          setBrainOpen(false)
          setView('projects')
          void store.openSession(id)
        }}
        onNew={(projectId) => {
          setBrainOpen(false)
          setView('projects')
          store.startDraft(projectId)
          focusComposer()
        }}
        brainOpen={brainOpen}
        onBrain={() => {
          setView('projects')
          setBrainOpen((open) => !open)
        }}
        manage={{
          create: (body) => store.createProject(body),
          rename: (id, name) => store.renameProject(id, name),
          remove: (id) => store.removeProject(id),
        }}
        onMove={(id, projectId) => void store.moveSession(id, projectId)}
        onDelete={(id, stop) => store.deleteSession(id, { stop })}
        onSettings={(event) => {
          setSettingsOrigin(originOf(event.currentTarget))
          setSheet(true)
        }}
      />
      <div class="vline" aria-hidden="true" />
      <main class="main">
        <header class="topbar">
          <h1 class="topbar-title">{title}</h1>
          {!brainOpen && !needsOpen && folder !== null && <FolderChip folder={folder} />}
          {!brainOpen && !needsOpen && chip !== null && <StatusChip chip={chip} />}
          {!brainOpen && !needsOpen && session !== undefined && (
            <HeaderChatActions
              title={session.title}
              running={sessionRunning(session.state)}
              onDelete={() =>
                store.deleteSession(session.id, { stop: sessionRunning(session.state) })
              }
            />
          )}
          {store.connection.value === 'reconnecting' && <span class="offline">Reconnecting</span>}
        </header>
        <div class="view" key={needsOpen ? 'needs' : brainOpen ? 'brain' : 'chat'}>
          {needsOpen ? (
            <NeedsView
              sessions={store.needsYouSessions.value}
              projects={store.projectRows.value}
              now={Date.now()}
              onOpen={(id) => {
                setView('projects')
                void store.openSession(id)
              }}
            />
          ) : brainOpen ? (
            <BrainView client={store.client.brain} setup={store.client.setup} />
          ) : (
            <>
              <Thread
                sessionId={selectedId}
                turns={turns}
                onAnswer={(turnId, body) => void store.answer(turnId, body)}
                onSuggest={(text) => void send({ text, skill: 'auto' })}
                modeHint={{ current: mode, onSwitch: (next) => void store.setMode(next) }}
                sky={{
                  projects: store.projectRows.value,
                  sessions: store.sessions.value,
                  onOpenProject: openProject,
                  onAddFolder: addFolder,
                }}
                footer={
                  planFor !== null ? (
                    <PlanStart onStart={() => void store.startPlan(planFor)} />
                  ) : undefined
                }
              />
              {store.error.value !== null && (
                <p class="toast" role="alert">
                  {store.error.value}
                </p>
              )}
              <Composer
                resume={resume}
                running={running}
                models={store.models.value}
                defaultModel={settings?.defaultModel}
                defaultOrchestrator={orchestratorSwitch.on}
                orchestratorNote={orchestratorSwitch.note}
                onOrchestratorChange={orchestratorSwitch.save}
                mode={mode}
                onMode={(next) => void store.setMode(next)}
                onSend={send}
                loadSkills={loadSkills}
                onLoadModel={(name) => store.loadModel(name)}
                onUnloadModel={(name, confirmed) => store.unloadModel(name, confirmed)}
                projectId={projectId}
                sessionId={selectedId}
                onStop={() => last !== null && void store.cancel(last.turnId)}
              />
            </>
          )}
        </div>
      </main>
      {sheet && settings !== null && (
        <SettingsPage
          settings={settings}
          origin={settingsOrigin}
          onOpenBrain={() => {
            setView('projects')
            setBrainOpen(true)
          }}
          models={store.models.value}
          onSave={(next) => store.saveSettings(next)}
          skillsApi={skillsApi}
          web={webApi}
          modelsApi={modelsApi}
          orchestratorApi={store.client}
          suggestedApi={store.client}
          screenApi={screenApi}
          permissionsApi={permissionsApi}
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
