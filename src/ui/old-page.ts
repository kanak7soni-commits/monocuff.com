import { unstable_isUnrecognizedActionError as isUnrecognizedActionError } from 'next/navigation'

/**
 * What a customer is told when the page was opened before a deployment that took away the action behind its button:
 * trying again, or looking at the connection, would never help. Nothing for every other failure, which each place
 * says in words of its own.
 *
 *   } catch (error) {
 *     setError(oldPage(error) ?? 'We could not check this PIN code. Please try again.')
 *   }
 *
 * It is rare: an action keeps its name from one deployment to the next (`nameActions` in next.config.ts).
 */
export const oldPage = (error: unknown): string | undefined =>
  isUnrecognizedActionError(error) ? 'Our website was updated after you opened this page. Please reload the page and try again.' : undefined
