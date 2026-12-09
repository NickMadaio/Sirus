// Builds SIRUS.app with the sidecar config (`pnpm -F @sirus/desktop bundle`).
//
// Tauri runs `cargo`, so Rust must be on PATH. A rustup install keeps it in ~/.cargo/bin,
// which some shells and tools never add (for example a GUI app's terminal). If `cargo` is
// missing from PATH but present there, add that folder for this build only.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'

const desktop = join(dirname(fileURLToPath(import.meta.url)), '..')
const rustupCargo = join(
  homedir(),
  '.cargo',
  'bin',
  process.platform === 'win32' ? 'cargo.exe' : 'cargo',
)

function onPath(command) {
  try {
    execFileSync(command, ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function buildEnv() {
  if (onPath('cargo')) return process.env
  if (!existsSync(rustupCargo)) {
    process.stderr.write('bundle: Rust (cargo) was not found. Install it from https://rustup.rs.\n')
    process.exit(1)
  }
  return { ...process.env, PATH: `${dirname(rustupCargo)}${delimiter}${process.env.PATH ?? ''}` }
}

const args = ['build', '--bundles', 'app', '--config', 'src-tauri/tauri.bundle.conf.json']
const result = spawnSync('pnpm', ['exec', 'tauri', ...args], {
  cwd: desktop,
  env: buildEnv(),
  stdio: 'inherit',
  shell: process.platform === 'win32',
})
process.exit(result.status ?? 1)
