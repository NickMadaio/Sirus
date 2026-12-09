import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import preact from '@preact/preset-vite'
import { defineConfig, type Plugin } from 'vite'

const root = fileURLToPath(new URL('.', import.meta.url))
const pkg = JSON.parse(readFileSync(`${root}package.json`, 'utf8')) as { version: string }
const coreUrl = process.env.SIRUS_CORE_URL
const coreToken = process.env.SIRUS_CORE_TOKEN

/**
 * Dev only: hands the page the core's token so EventSource can send `?token=`.
 * Without both env vars the page falls back to the in-memory mock core.
 * The built app never contains the token; Tauri injects `window.__SIRUS__.config`.
 */
function devConfig(): Plugin {
  return {
    name: 'sirus-dev-config',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__sirus/config.json', (_request, response) => {
        response.setHeader('Content-Type', 'application/json')
        response.end(
          JSON.stringify(
            coreUrl !== undefined && coreToken !== undefined
              ? { baseUrl: '', token: coreToken }
              : null,
          ),
        )
      })
    },
  }
}

export default defineConfig({
  root,
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [preact(), devConfig()],
  resolve: { conditions: ['source'] },
  server: {
    // Must match `devUrl` in src-tauri/tauri.conf.json.
    port: 5174,
    strictPort: true,
    proxy:
      coreUrl !== undefined && coreToken !== undefined
        ? {
            '/api': {
              target: coreUrl,
              changeOrigin: true,
              headers: { Authorization: `Bearer ${coreToken}` },
            },
          }
        : {},
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        index: `${root}index.html`,
        chatbar: `${root}chatbar.html`,
      },
    },
  },
})
