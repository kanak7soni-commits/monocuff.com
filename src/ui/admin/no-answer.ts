import { unstable_isUnrecognizedActionError as isUnrecognizedActionError } from 'next/navigation'
import { NO_ANSWER, OLD_PAGE, type AdminFailure } from '@/lib/admin-result'

/**
 * What staff are told when an action did not answer: that the connection was lost, or what could not be read
 * (`message`), or that the page was opened before a deployment that took the action away and only a new one helps.
 */
export const noAnswer = (error: unknown, message = NO_ANSWER): AdminFailure => (isUnrecognizedActionError(error) ? OLD_PAGE : { ok: false, message })
