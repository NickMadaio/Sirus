// Builds SIRUS.app with the sidecar config (`pnpm -F @sirus/desktop bundle`).
//
// Tauri runs `cargo`, so Rust must be on PATH. A rustup install keeps it in ~/.cargo/bin,
// which some shells and tools never add (for example a GUI app's terminal). If `cargo` is
// missing from PATH but present there, add that folder for this build only.
//
// Signing: ad hoc ("-") by default. Set SIRUS_SIGN_IDENTITY to a codesigning identity in your
// keychain (see `security find-identity -v -p codesigning`) to sign with it instead; the
// helper's bundle.sh reads the same variable. A stable identity lets macOS keep the helper's
// Accessibility and Screen Recording grants across rebuilds. Tauri reads it as
// APPLE_SIGNING_IDENTITY, which still wins when set.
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

function withIdentity(env) {
  const identity = env.SIRUS_SIGN_IDENTITY
  if (identity === undefined || identity === '' || env.APPLE_SIGNING_IDENTITY) return env
  return { ...env, APPLE_SIGNING_IDENTITY: identity }
}

function cargoEnv() {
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
  env: withIdentity(cargoEnv()),
  stdio: 'inherit',
  shell: process.platform === 'win32',
})
process.exit(result.status ?? 1)
