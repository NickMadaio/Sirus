import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Workspace packages export a `source` condition pointing at src/, so tests
  // run against the TypeScript sources without building dependencies first.
  resolve: { conditions: ['source'] },
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts', 'apps/*/src/**/*.ts'],
      // Entry points (`bin.ts`, `*-main.ts`) only wire process I/O to tested
      // functions; CI smoke-runs the built CLI instead. `index.ts` re-exports.
      exclude: ['**/*.test.ts', '**/index.ts', '**/*-main.ts', '**/bin.ts'],
      reporter: ['text', 'lcov'],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
})
