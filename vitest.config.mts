import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 30000,
    setupFiles: ['dotenv/config', './tests/setup/devDbGuard.ts'],
    fileParallelism: false,
    pool: 'vmForks',
  },
})
