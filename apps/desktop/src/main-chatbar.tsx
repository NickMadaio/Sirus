import { ChatBar } from './chatbar/ChatBar.js'
import { boot } from './core/boot.js'
import './styles/index.css'

void boot((store, params) => <ChatBar store={store} initialSession={params.get('session')} />)
