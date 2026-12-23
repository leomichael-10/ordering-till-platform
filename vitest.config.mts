import { defineConfig } from 'vitest/config'

// `vitest run` uses a fresh local embedded Postgres; `vitest run --mode neon` uses the Neon dev
// branch from .env, as before.
export default defineConfig(({ mode }) => ({
  test: {
    environment: 'node',
    // e2e/ holds the Playwright browser tests (B12), run by `npm run test:e2e`.
    exclude: ['**/node_modules/**', 'e2e/**'],
    // Real round trips to a remote dev Postgres branch; a test with many sequential ones can
    // occasionally outrun a tighter budget when the branch is slow to respond.
    testTimeout: 60000,
    globalSetup: mode === 'neon' ? [] : ['./tests/setup/localDb.ts'],
    setupFiles: ['dotenv/config', './tests/setup/devDbGuard.ts'],
    fileParallelism: false,
    pool: 'vmForks',
  },
}))
