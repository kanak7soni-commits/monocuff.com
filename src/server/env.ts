import 'server-only'

import { z } from 'zod'
import { databaseUrl, hostSiteUrl, MISSING_DATABASE_URL } from '@/lib/hosting'

const schema = z.object({
  DATABASE_URL: z.string({ error: MISSING_DATABASE_URL }).url(),
  SESSION_SECRET: z
    .string({ error: 'SESSION_SECRET is not set. Set it to a long random string (openssl rand -base64 48) in .env.local or in the host’s environment variables.' })
    .min(32, 'SESSION_SECRET must be at least 32 characters'),
  SITE_URL: z.string().url().default('http://localhost:3000'),
  PAYMENT_PROVIDER: z.enum(['test']).default('test'),
  MESSAGE_PROVIDER: z.enum(['outbox']).default('outbox'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /**
   * Bearer token for scheduled jobs (POST /api/cron/*). Optional: when it is unset or blank the
   * cron endpoints refuse every request.
   */
  CRON_SECRET: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().min(32, 'CRON_SECRET must be at least 32 characters').optional(),
  ),
})

export const env = schema.parse({ ...process.env, DATABASE_URL: databaseUrl(), SITE_URL: hostSiteUrl() })

/** True when payments go through the built-in test gateway (no money moves). */
export const isTestPayments = env.PAYMENT_PROVIDER === 'test'

/** True while messages are only written to the outbox (no SMS, WhatsApp or email is sent). */
export const isTestMessages = env.MESSAGE_PROVIDER === 'outbox'
