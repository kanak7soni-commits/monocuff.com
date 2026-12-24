import postgres from 'postgres'

/*
 * The database of the shop under test. A worker of Playwright runs one spec after another in the same process, and all of
 * them use this one connection: no spec closes it. It closes by itself while nobody asks anything.
 */
export const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1, idle_timeout: 5 })
