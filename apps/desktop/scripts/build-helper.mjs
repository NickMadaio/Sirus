// Builds the computer-use helper ("SIRUS Helper.app") so `pnpm app:build` can ship it inside
// SIRUS.app at Contents/Helpers (see src-tauri/tauri.bundle.conf.json). macOS only for now.
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'

if (process.platform !== 'darwin') {
  process.stderr.write('build-helper: the computer-use helper is macOS-only for now; skipped.\n')
  process.exit(0)
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const script = join(root, 'helpers', 'mac', 'scripts', 'bundle.sh')
const result = spawnSync('bash', [script], { stdio: 'inherit' })
process.exit(result.status ?? 1)
