// Builds the SIRUS core server as a Node single executable application (SEA) and writes it to
// src-tauri/binaries/sirus-server-<target-triple>, where Tauri's `bundle.externalBin` expects it.
//
//   pnpm -F @sirus/desktop build:sidecar
//
// Why `node --build-sea`: Node 26 builds the executable in one step (no postject, no manual
// fuse flip). Why a CommonJS bundle: a SEA entry is a script and `import.meta` is empty in it,
// so the path helpers (`moduleDirOf`) detect the SEA at run time instead.
//
// The Node that becomes the executable must be an official build (nodejs.org, or the one
// `actions/setup-node` installs): it has to carry the SEA fuse and link nothing outside the
// system. Homebrew's Node does neither. Point `SIRUS_SEA_NODE` at one if the running Node is not.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { build } from 'esbuild'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const entry = join(root, 'apps', 'server', 'src', 'bin.ts')
const workDir = join(root, 'apps', 'desktop', 'node_modules', '.cache', 'sidecar')
const binDir = join(root, 'apps', 'desktop', 'src-tauri', 'binaries')
const SEA_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'

function hostTriple() {
  const out = execFileSync('rustc', ['-vV'], { encoding: 'utf8' })
  const host = /^host: (\S+)$/m.exec(out)?.[1]
  if (host === undefined) throw new Error('could not read the host target triple from `rustc -vV`')
  return host
}

function seaNode() {
  const node = process.env.SIRUS_SEA_NODE || process.execPath
  if (!readFileSync(node).includes(SEA_FUSE)) {
    throw new Error(
      `${node} cannot build a single executable (no SEA fuse; Homebrew's Node is built this way). ` +
        'Use an official Node build from nodejs.org and set SIRUS_SEA_NODE to it.',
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
  const triple = hostTriple()
  const node = seaNode()
  mkdirSync(workDir, { recursive: true })
  mkdirSync(binDir, { recursive: true })
  const script = join(workDir, 'server.cjs')
  const output = join(binDir, `sirus-server-${triple}${process.platform === 'win32' ? '.exe' : ''}`)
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
