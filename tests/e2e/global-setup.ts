import { execSync } from 'node:child_process'

/** Migrates and reseeds the test database, then adds the catalogue the specs need on top of the seed. */
export default function globalSetup() {
  const env = {
    ...process.env,
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test',
  }
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts && npx tsx tests/e2e/fixtures.ts', { env, stdio: 'inherit' })
}
