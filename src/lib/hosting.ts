/**
 * Settings read from the host's environment, shared by the app and the scripts.
 *
 * The project names its database address DATABASE_URL. Hosts' Postgres integrations name it
 * differently (Vercel's Neon integration sets DATABASE_URL; Supabase and Vercel Postgres set
 * POSTGRES_URL), so both are read. Migrations prefer the direct address the integrations also
 * provide, because a transaction pooler is not suitable for them.
 */

type Env = Record<string, string | undefined>

const first = (...values: (string | undefined)[]) => values.map((v) => v?.trim()).find((v) => !!v)

export const MISSING_DATABASE_URL =
  'DATABASE_URL is not set. On your computer, copy .env.example to .env.local. On a host such as Vercel, connect a Postgres database to the project (it sets DATABASE_URL), then deploy again.'

/** The address the app uses: DATABASE_URL, else POSTGRES_URL. */
export function databaseUrl(env: Env = process.env): string | undefined {
  return first(env.DATABASE_URL, env.POSTGRES_URL)
}

/** The address for migrations and seeding: the direct (unpooled) one when the host provides it. */
export function directDatabaseUrl(env: Env = process.env): string | undefined {
  return first(env.DATABASE_URL_UNPOOLED, env.POSTGRES_URL_NON_POOLING, env.DATABASE_URL, env.POSTGRES_URL)
}

/**
 * True for an address that goes through a transaction pooler (PgBouncer), where prepared
 * statements cannot be relied on: Neon's "-pooler" hosts, Supabase's port 6543, or an explicit
 * pgbouncer=true.
 */
export function isPooledUrl(url: string): boolean {
  return /-pooler\.|[?&]pgbouncer=true|:6543(?:\/|$)/.test(url)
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
