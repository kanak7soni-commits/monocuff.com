import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Integration tests run against the tenter_test database, one file at a time.
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      'server-only': fileURLToPath(new URL('./tests/unit/server-only-stub.ts', import.meta.url)),
    },
  },
  test: {
    include: ['tests/integration/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    setupFiles: ['tests/integration/setup.ts'],
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test',
      SESSION_SECRET: 'integration-test-secret-integration-test-secret',
      SITE_URL: 'http://localhost:3000',
      PAYMENT_PROVIDER: 'test',
      MESSAGE_PROVIDER: 'outbox',
      // Uploads stay on this computer, whatever its own settings are.
      VERCEL: '',
      BLOB_STORE_ID: '',
      BLOB_READ_WRITE_TOKEN: '',
      NODE_ENV: 'test',
    },
    testTimeout: 30_000,
    // Most files migrate and reseed in beforeAll (the seed loads the site's starting content too): about
    // 6 s on a quiet machine, more while a build runs beside it.
    hookTimeout: 60_000,
  },
})
