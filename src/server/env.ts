import 'server-only'

import { readHostSettings } from '@/lib/host-settings'

const read = readHostSettings()
if (!read.ok) throw new Error(`The shop cannot start with its settings as they are.\n${read.problems.join('\n')}`)

/** The settings the shop runs on (src/lib/host-settings.ts says what each may be). */
export const env = read.settings

/** True when payments go through the built-in test gateway (no money moves). */
export const isTestPayments = env.PAYMENT_PROVIDER === 'test'

/** True while no service is connected: messages are only written to the outbox (no SMS, WhatsApp or email is sent). */
export const isTestMessages = env.MESSAGE_PROVIDER === 'outbox'
