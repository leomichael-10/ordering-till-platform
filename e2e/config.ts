export const E2E_PORT = 3100
export const E2E_DB_PORT = 54331
export const E2E_DATABASE_URL = `postgresql://postgres:postgres@localhost:${E2E_DB_PORT}/casheir_e2e`
export const BASE_URL = `http://localhost:${E2E_PORT}`
import path from 'node:path'
/** F8/C9: screenshots are saved outside the repo. */
export const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR ?? path.resolve(process.cwd(), '..', 'casheir-screenshots')
