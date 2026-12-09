import { HomeApp } from './home/HomeApp.js'
import { boot } from './core/boot.js'
import { startNotifier } from './notify/notifier.js'
import { bridge } from './ui/bridge.js'
import './styles/index.css'

// Only home shows notifications: every window hears the same stream, so one would be three.
void boot((store, params) => {
  const hooks = bridge().notify
  if (hooks !== undefined) {
    startNotifier({
      sessions: store.sessions,
      settings: store.settings,
      hooks,
      openSession: (id) => void store.openSession(id),
    })
  }
  return <HomeApp store={store} initialSession={params.get('session')} />
})
