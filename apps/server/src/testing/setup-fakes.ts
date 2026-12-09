/** Setup deps for server tests: temp folders and fakes, wired to the test's own settings store. */
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSetupService, type SetupDeps, type SetupService } from '@sirus/setup'
import { testDeps } from '@sirus/setup/testing'
import type { SettingsStore } from '../settings-store.js'

/** A real setup service over fakes (nothing on the network, no model runtime, no helper). */
export async function createTestSetup(
  settings: SettingsStore,
  overrides: Partial<SetupDeps> = {},
): Promise<{ readonly setup: SetupService; readonly deps: SetupDeps }> {
  const root = await mkdtemp(join(tmpdir(), 'sirus-server-setup-'))
  const deps: SetupDeps = {
    ...testDeps({ homeDir: join(root, 'home'), dataDir: join(root, 'data') }),
    settings,
    ...overrides,
  }
  return { setup: createSetupService(deps), deps }
}
