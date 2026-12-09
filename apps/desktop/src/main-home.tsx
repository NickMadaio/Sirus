import { HomeApp } from './home/HomeApp.js'
import { boot } from './core/boot.js'
import './styles/index.css'

void boot((store, params) => <HomeApp store={store} initialSession={params.get('session')} />)
