/**
 * Settings read from the host's environment, shared by the app and the scripts.
 *
 * The project names its database address DATABASE_URL. Hosts' Postgres integrations name it
 * differently (Vercel's Neon integration sets DATABASE_URL; Supabase and Vercel Postgres set
 * POSTGRES_URL), and Vercel's "Connect" dialog can add a prefix to every name it sets
 * (STORAGE_DATABASE_URL), so all of these are read. Migrations prefer the direct address the
 * integrations also provide, because a transaction pooler is not suitable for them.
 */

type Env = Record<string, string | undefined>

const first = (...values: (string | undefined)[]) => values.map((v) => v?.trim()).find((v) => !!v)

/** The value of NAME, or of a prefixed PREFIX_NAME set by a host integration (the first by name). */
function named(env: Env, name: string): string | undefined {
  const exact = env[name]?.trim()
  if (exact) return exact
  const key = Object.keys(env)
    .filter((k) => k.endsWith(`_${name}`) && env[k]?.trim())
    .sort()[0]
  return key ? env[key]!.trim() : undefined
}

export const MISSING_DATABASE_URL =
  'DATABASE_URL is not set. On your computer, copy .env.example to .env.local. On a host such as Vercel, connect a Postgres database to the project (it sets DATABASE_URL), then deploy again.'

/** The address the app uses: DATABASE_URL, else POSTGRES_URL (either may carry a prefix). */
export function databaseUrl(env: Env = process.env): string | undefined {
  return first(named(env, 'DATABASE_URL'), named(env, 'POSTGRES_URL'))
}

/** The address for migrations and seeding: the direct (unpooled) one when the host provides it. */
export function directDatabaseUrl(env: Env = process.env): string | undefined {
  return first(named(env, 'DATABASE_URL_UNPOOLED'), named(env, 'POSTGRES_URL_NON_POOLING'), databaseUrl(env))
}

/**
 * The names (never the values) of the variables that look like database settings, for build logs:
 * "DATABASE_URL, PGHOST" or "none".
 */
export function databaseVariableNames(env: Env = process.env): string {
  const names = Object.keys(env)
    .filter((k) => /DATABASE|POSTGRES|^PG|_PG/.test(k) && env[k]?.trim())
    .sort()
  return names.length ? names.join(', ') : 'none'
}

/**
 * True for an address that goes through a transaction pooler (PgBouncer), where prepared
 * statements cannot be relied on: Neon's "-pooler" hosts, Supabase's port 6543, or an explicit
 * pgbouncer=true.
 */
export function isPooledUrl(url: string): boolean {
  return /-pooler\.|[?&]pgbouncer=true|:6543(?:\/|$)/.test(url)
}

/** What an address may say behind its question mark: how the driver connects, and PostgreSQL's own settings. */
const SAID_IN_ADDRESS = new Set([
  ...['ssl', 'sslmode', 'sslnegotiation', 'target_session_attrs', 'connect_timeout', 'idle_timeout', 'max_lifetime', 'max_pipeline', 'keep_alive', 'backoff', 'fetch_types'],
  ...['application_name', 'client_encoding', 'options', 'search_path', 'timezone', 'statement_timeout', 'lock_timeout', 'idle_in_transaction_session_timeout'],
])

/**
 * The address as the driver takes it. Hosts and other programs write words of their own behind the question mark
 * (Supabase's `supa`, Neon's `channel_binding`, Prisma's `schema` and `pgbouncer`), which the driver hands to
 * PostgreSQL as settings; it knows none of them, and refuses the connection. They are left out.
 */
export function driverUrl(url: string): string {
  const [address, ...rest] = url.split('?')
  const said = rest.join('?').split('&').filter((word) => SAID_IN_ADDRESS.has(word.split('=')[0]!.toLowerCase()))
  return said.length ? `${address}?${said.join('&')}` : address!
}

/** The value of a <PREFIX>_<name> in Blob's own form (the prefix is chosen where the store is connected). */
function prefixedBlobValue(env: Env, name: string, form: RegExp): string | undefined {
  const keys = Object.keys(env).filter((key) => key.endsWith(`_${name}`) && form.test(env[key]?.trim() ?? ''))
  return first(...keys.sort().map((key) => env[key]))
}

/**
 * What signs the shop in to its Vercel Blob store, as @vercel/blob takes it: the read-write token where
 * the connection has one, else the store's id, which connecting a store sets (BLOB_STORE_ID) and which goes
 * with the project's own identity on Vercel. A store connected without a prefix comes before one with a
 * prefix, which may be there for something else. Undefined while no store is connected.
 */
export function blobStore(env: Env = process.env): { token: string } | { storeId: string } | undefined {
  const stores = [
    { token: first(env.BLOB_READ_WRITE_TOKEN), storeId: first(env.BLOB_STORE_ID) },
    { token: prefixedBlobValue(env, 'READ_WRITE_TOKEN', /^vercel_blob_rw_/), storeId: prefixedBlobValue(env, 'STORE_ID', /^store_/) },
  ]
  for (const { token, storeId } of stores) {
    if (token) return { token }
    if (storeId) return { storeId }
  }
  return undefined
}

/**
 * Whether uploaded photographs have a place: true once a Blob store is connected, false on Vercel
 * without one (it keeps no files of its own), null on a host with a disk, which needs none.
 */
export function photographStorage(env: Env = process.env): boolean | null {
  if (blobStore(env)) return true
  return first(env.VERCEL) ? false : null
}

/**
 * Whether the host keeps the drawn pages itself, for every running copy of the shop, as Vercel does; on a server of
 * its own the shop keeps them (`cacheHandler` in next.config.ts). Vercel names itself to every build, and to the
 * running shop while the project exposes its system environment variables, as it does from the start.
 */
export function hostKeepsPages(env: Env = process.env): boolean {
  return Boolean(first(env.VERCEL, env.NOW_BUILDER))
}

/**
 * The public address of the site: SITE_URL, else the production address Vercel provides
 * (VERCEL_PROJECT_PRODUCTION_URL, without a scheme), else undefined.
 */
export function hostSiteUrl(env: Env = process.env): string | undefined {
  const explicit = first(env.SITE_URL)
  if (explicit) return explicit
  const vercel = first(env.VERCEL_PROJECT_PRODUCTION_URL)
  return vercel ? `https://${vercel.replace(/^https?:\/\//, '')}` : undefined
}
