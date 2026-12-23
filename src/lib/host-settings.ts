import { z } from 'zod'
import { databaseUrl, hostSiteUrl, MISSING_DATABASE_URL } from './hosting'

/**
 * The settings the shop runs on, from the environment (.env.local on a computer, the host's own settings
 * elsewhere): what each may be, and what is said when it is missing or wrong. Read by src/server/env.ts
 * when the shop starts, and by scripts/setup-db.ts before a deployment touches the database.
 */

/** The secret written in .env.example, which anyone can read: it signs nothing on a real address. */
export const EXAMPLE_SESSION_SECRET = 'change-me-to-a-long-random-string'

const NEW_SECRET = 'a long random string (openssl rand -base64 48)'

/** A setting that may be left out: a blank one counts as unset. */
const optional = <Schema extends z.ZodType>(value: Schema) => z.preprocess((given) => (typeof given === 'string' && given.trim() === '' ? undefined : given), value.optional())

/** True for a shop opened on the computer it runs on. */
const isLocal = (address: string) => URL.canParse(address) && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(address).hostname)

const schema = z
  .object({
    DATABASE_URL: z.string({ error: MISSING_DATABASE_URL }).url('DATABASE_URL must be the address of a PostgreSQL database, for example postgres://user:password@host:5432/name'),
    SESSION_SECRET: z
      .string({ error: `SESSION_SECRET is not set. Set it to ${NEW_SECRET} in .env.local or in the host’s environment variables.` })
      .min(32, 'SESSION_SECRET must be at least 32 characters'),
    SITE_URL: z.string().url('SITE_URL must be a full address, for example https://www.example.in').default('http://localhost:3000'),
    PAYMENT_PROVIDER: optional(z.enum(['test'], { error: 'PAYMENT_PROVIDER can only be “test” until a payment provider is added to the shop (src/server/payments).' })).transform((provider) => provider ?? 'test'),
    /** What sends messages: `outbox` keeps them in the office, unsent; `resend` sends the emails through Resend (src/server/senders). */
    MESSAGE_PROVIDER: optional(z.enum(['outbox', 'resend'], { error: 'MESSAGE_PROVIDER must be “outbox” or “resend”.' })).transform((provider) => provider ?? 'outbox'),
    /** Resend's API key ("re_…"), with MESSAGE_PROVIDER=resend. */
    RESEND_API_KEY: optional(z.string().trim()),
    /** Resend's address; only tests set another. */
    RESEND_API_URL: optional(z.url()),
    /** The address emails come from, on a domain verified with Resend. Unset: customer care's (Settings, Contact and legal). */
    EMAIL_FROM: optional(z.string().trim().pipe(z.email('EMAIL_FROM must be an email address, for example orders@example.in'))),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    /**
     * Bearer token for scheduled jobs (POST /api/cron/*). Optional: when it is unset or blank the
     * cron endpoints refuse every request.
     */
    CRON_SECRET: optional(z.string().min(32, 'CRON_SECRET must be at least 32 characters')),
  })
  .refine((value) => value.MESSAGE_PROVIDER !== 'resend' || value.RESEND_API_KEY, {
    path: ['RESEND_API_KEY'],
    message: 'RESEND_API_KEY is not set. MESSAGE_PROVIDER=resend needs the API key of the store’s Resend account.',
  })
  .refine((value) => value.SESSION_SECRET !== EXAMPLE_SESSION_SECRET || isLocal(value.SITE_URL), {
    path: ['SESSION_SECRET'],
    message: `SESSION_SECRET is still the example from .env.example, which anyone can read. Set it to ${NEW_SECRET}.`,
  })

export type HostSettings = z.output<typeof schema>

/** The settings, or what is wrong with them, each problem in a sentence that names its setting. */
export function readHostSettings(env: Record<string, string | undefined> = process.env): { ok: true; settings: HostSettings } | { ok: false; problems: string[] } {
  const read = schema.safeParse({ ...env, DATABASE_URL: databaseUrl(env), SITE_URL: hostSiteUrl(env) })
  if (read.success) return { ok: true, settings: read.data }
  return {
    ok: false,
    problems: read.error.issues.map((issue) => {
      const name = String(issue.path[0] ?? '')
      return issue.message.includes(name) ? issue.message : `${name}: ${issue.message}`
    }),
  }
}
