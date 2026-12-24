import postgres from 'postgres'

/*
 * The database of the shop under test. A worker of Playwright runs one spec after another in the same process, and all of
 * them use this one connection: no spec closes it. It closes by itself while nobody asks anything.
 */
export const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1, idle_timeout: 5 })

/** After a change made in the database itself: the shop keeps its pages, and hears within two seconds that these have changed. */
export async function tellShop(tag: 'catalog' | 'site:sides') {
  await db`insert into expired_tags (tag, at) values (${tag}, clock_timestamp()) on conflict (tag) do update set at = excluded.at`
}
