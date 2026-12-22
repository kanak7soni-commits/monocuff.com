import 'server-only'

import { z } from 'zod'
import { databaseUrl, hostSiteUrl, MISSING_DATABASE_URL } from '@/lib/hosting'

/** A setting that may be left out: a blank one counts as unset. */
const optional = <Schema extends z.ZodType>(value: Schema) => z.preprocess((given) => (typeof given === 'string' && given.trim() === '' ? undefined : given), value.optional())

const schema = z.object({
  DATABASE_URL: z.string({ error: MISSING_DATABASE_URL }).url(),
  SESSION_SECRET: z
    .string({ error: 'SESSION_SECRET is not set. Set it to a long random string (openssl rand -base64 48) in .env.local or in the host’s environment variables.' })
    .min(32, 'SESSION_SECRET must be at least 32 characters'),
  SITE_URL: z.string().url().default('http://localhost:3000'),
  PAYMENT_PROVIDER: z.enum(['test']).default('test'),
  /** What sends messages: `outbox` keeps them in the office, unsent; `resend` sends the emails through Resend (src/server/senders). */
  MESSAGE_PROVIDER: optional(z.enum(['outbox', 'resend'])).transform((provider) => provider ?? 'outbox'),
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
}).refine((value) => value.MESSAGE_PROVIDER !== 'resend' || value.RESEND_API_KEY, {
  path: ['RESEND_API_KEY'],
  message: 'RESEND_API_KEY is not set. MESSAGE_PROVIDER=resend needs the API key of the store’s Resend account.',
})

export const env = schema.parse({ ...process.env, DATABASE_URL: databaseUrl(), SITE_URL: hostSiteUrl() })

/** True when payments go through the built-in test gateway (no money moves). */
export const isTestPayments = env.PAYMENT_PROVIDER === 'test'

/** True while no service is connected: messages are only written to the outbox (no SMS, WhatsApp or email is sent). */
export const isTestMessages = env.MESSAGE_PROVIDER === 'outbox'
