// Builds the SIRUS core server as a Node single executable application (SEA) and writes it to
// "src-tauri/binaries/SIRUS Core-<target-triple>", where Tauri's `bundle.externalBin` expects it.
//
//   pnpm -F @sirus/desktop build:sidecar
//
// Why `node --build-sea`: Node 26 builds the executable in one step (no postject, no manual
// fuse flip). Why a CommonJS bundle: a SEA entry is a script and `import.meta` is empty in it,
// so the path helpers (`moduleDirOf`) detect the SEA at run time instead.
//
// The Node that becomes the executable must be an official build (nodejs.org, or the one
// `actions/setup-node` installs): it has to carry the SEA fuse and link nothing outside the
// system. Homebrew's Node does neither. The script uses, in order: `SIRUS_SEA_NODE`, the newest
// official Node unpacked under apps/desktop/.cache/sea-node/, then the running Node.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { build } from 'esbuild'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const entry = join(root, 'apps', 'server', 'src', 'bin.ts')
const workDir = join(root, 'apps', 'desktop', 'node_modules', '.cache', 'sidecar')
const binDir = join(root, 'apps', 'desktop', 'src-tauri', 'binaries')
const seaCache = join(root, 'apps', 'desktop', '.cache', 'sea-node')
// The name Activity Monitor shows. Must match `externalBin` in src-tauri/tauri.bundle.conf.json
// and `SIDECAR` in src-tauri/src/core_sidecar.rs. ("SIRUS Helper" is the computer-use helper.)
const SIDECAR_NAME = 'SIRUS Core'
const SEA_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'

// Tauri names sidecars by Rust target triple. Derived from Node, so no Rust is needed here.
const TRIPLES = {
  'darwin-arm64': 'aarch64-apple-darwin',
  'darwin-x64': 'x86_64-apple-darwin',
  'win32-x64': 'x86_64-pc-windows-msvc',
  'win32-arm64': 'aarch64-pc-windows-msvc',
  'linux-x64': 'x86_64-unknown-linux-gnu',
  'linux-arm64': 'aarch64-unknown-linux-gnu',
}

function hostTriple() {
  const triple = TRIPLES[`${process.platform}-${process.arch}`]
  if (triple === undefined)
    throw new Error(`no target triple for ${process.platform}-${process.arch}`)
  return triple
}

// The Tauri step after this one needs cargo. Fail now, with the fix, rather than after the build.
function checkCargo() {
  const candidates = ['cargo', join(homedir(), '.cargo', 'bin', 'cargo')]
  if (candidates.some((c) => runs(c))) return
  throw new Error(
    'Rust (cargo) was not found. Install it from rustup.rs, or run `source ~/.cargo/env`.',
  )
}

function runs(command) {
  try {
    execFileSync(command, ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function cachedNode() {
  if (!existsSync(seaCache)) return undefined
  const found = readdirSync(seaCache)
    .filter((name) => name.startsWith('node-v'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((name) => join(seaCache, name, 'bin', process.platform === 'win32' ? 'node.exe' : 'node'))
    .filter((path) => existsSync(path))
  return found.at(-1)
}

function seaNode() {
  const node = process.env.SIRUS_SEA_NODE || cachedNode() || process.execPath
  if (!readFileSync(node).includes(SEA_FUSE)) {
    throw new Error(
      `${node} cannot build a single executable (no SEA fuse; Homebrew's Node is built this way). ` +
        'Unpack an official Node build from nodejs.org into apps/desktop/.cache/sea-node/, or set SIRUS_SEA_NODE to one.',
    )
  }
  return node
}

async function bundle(outfile) {
  const pkg = JSON.parse(readFileSync(join(root, 'apps', 'server', 'package.json'), 'utf8'))
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    // Resolve `@sirus/*` to workspace sources, so no stale dist/ is bundled.
    conditions: ['source'],
    banner: {
      js: "const __sirusMetaUrl = require('node:url').pathToFileURL(process.execPath).href;",
    },
    define: {
      'import.meta.url': '__sirusMetaUrl',
      __SIRUS_SERVER_VERSION__: JSON.stringify(pkg.version),
    },
    logLevel: 'warning',
  })
}

function makeSea(node, script, output) {
  const config = join(workDir, 'sea-config.json')
  writeFileSync(
    config,
    JSON.stringify({ main: script, output, disableExperimentalSEAWarning: true }),
  )
  rmSync(output, { force: true })
  execFileSync(node, ['--build-sea', config], { stdio: ['ignore', 'ignore', 'inherit'] })
}

// Injecting the blob invalidates the signature macOS requires on arm64: replace it ad hoc.
function resign(output) {
  if (process.platform !== 'darwin') return
  execFileSync('codesign', ['--remove-signature', output], { stdio: 'inherit' })
  execFileSync('codesign', ['--sign', '-', output], { stdio: 'inherit' })
}

async function main() {
  checkCargo()
  const triple = hostTriple()
  const node = seaNode()
  process.stdout.write(`sidecar: building with ${node}\n`)
  mkdirSync(workDir, { recursive: true })
  mkdirSync(binDir, { recursive: true })
  const script = join(workDir, 'server.cjs')
  const output = join(
    binDir,
    `${SIDECAR_NAME}-${triple}${process.platform === 'win32' ? '.exe' : ''}`,
  )
  await bundle(script)
  makeSea(node, script, output)
  resign(output)
  if (!existsSync(output)) throw new Error(`the sidecar was not written to ${output}`)
  process.stdout.write(`sidecar: ${output}\n`)
}

main().catch((error) => {
  process.stderr.write(`build-sidecar: ${error instanceof Error ? error.message : error}\n`)
  process.exit(1)
})
