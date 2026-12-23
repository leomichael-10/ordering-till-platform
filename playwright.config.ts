import 'dotenv/config'
import { defineConfig, devices } from '@playwright/test'
import { BASE_URL } from './e2e/config'

// B12: real-browser tests. `npm run test:e2e` builds the app, then e2e/server.ts starts a fresh
// local embedded Postgres and `next start`. Never Neon, never production.
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  fullyParallel: false,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  use: { baseURL: BASE_URL, ...devices['Pixel 7'], serviceWorkers: 'allow', trace: 'retain-on-failure' },
  webServer: {
    command: 'npx tsx e2e/server.ts',
    url: `${BASE_URL}/choco/staff`,
    timeout: 240_000,
    reuseExistingServer: false,
    stdout: 'ignore',
    stderr: 'pipe',
  },
})
