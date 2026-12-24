import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end journeys run against a production build on port 3200 using the tenter_test
 * database, which global-setup migrates and reseeds before every run. E2E_PORT, E2E_DIST_DIR
 * and TEST_DATABASE_URL let several runs work side by side.
 */
const PORT = Number(process.env.E2E_PORT ?? 3200)
const env = {
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test',
  SESSION_SECRET: 'e2e-session-secret-e2e-session-secret-e2e',
  SITE_URL: `http://localhost:${PORT}`,
  PAYMENT_PROVIDER: 'test',
  MESSAGE_PROVIDER: 'outbox',
  // Uploads stay on this computer, whatever its own settings are.
  BLOB_STORE_ID: '',
  BLOB_READ_WRITE_TOKEN: '',
  NEXT_DIST_DIR: process.env.E2E_DIST_DIR ?? '.next-e2e',
}

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // A journey is long, and a busy machine three times slower.
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: process.env.E2E_REPORT_DIR ?? 'playwright-report' }]],
  outputDir: process.env.E2E_OUTPUT_DIR ?? 'test-results',
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
  ],
  webServer: {
    // The build prerenders catalogue pages, so the database is prepared first; the server starts
    // before global setup, which prepares it again for the tests themselves.
    command: `npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts && npx tsx tests/e2e/fixtures.ts && npx next build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
    env,
  },
})
