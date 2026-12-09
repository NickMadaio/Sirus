import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const packagesDir = fileURLToPath(new URL('./packages/', import.meta.url))

export default defineConfig({
  // Tests run against workspace sources, never a stale or missing dist/.
  // Workspace packages are symlinked into node_modules, which Vitest would
  // otherwise externalize and let Node resolve to dist/ (default condition).
  resolve: {
    alias: [
      {
        find: /^@sirus\/contracts\/testing$/,
        replacement: `${packagesDir}contracts/src/testing.ts`,
      },
      {
        find: /^@sirus\/setup\/testing$/,
        replacement: `${packagesDir}setup/src/testing.ts`,
      },
      { find: /^@sirus\/([a-z-]+)$/, replacement: `${packagesDir}$1/src/index.ts` },
    ],
  },
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.{ts,tsx}'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts', 'apps/*/src/**/*.{ts,tsx}'],
      // Entry points (`bin.ts`, `*-main.ts`) only wire process I/O to tested
      // functions; CI smoke-runs the built CLI instead. `index.ts` re-exports.
      // `main-*.tsx` are the desktop window entries: they only call `boot` and render.
      exclude: [
        '**/*.test.{ts,tsx}',
        '**/index.ts',
        '**/*-main.ts',
        '**/main-*.tsx',
        '**/bin.ts',
        '**/fixtures.ts',
      ],
      reporter: ['text', 'lcov'],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
})
