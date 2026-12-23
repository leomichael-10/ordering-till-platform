import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    // Real round trips to a remote dev Postgres branch; a test with many sequential ones can
    // occasionally outrun a tighter budget when the branch is slow to respond.
    testTimeout: 60000,
    setupFiles: ['dotenv/config', './tests/setup/devDbGuard.ts'],
    fileParallelism: false,
    pool: 'vmForks',
  },
})
