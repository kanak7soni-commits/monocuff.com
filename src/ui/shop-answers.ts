/** How long the shop is waited for: an answer that never comes is none. */
const PATIENCE_MS = 10_000

/**
 * Whether the shop answers now: not without a connection, nor while a deployment takes the server away. Asked by
 * what would otherwise leave the browser's own error page in place of the page a customer or staff have open.
 */
export async function shopAnswers(): Promise<boolean> {
  const waiting = new AbortController()
  const timer = window.setTimeout(() => waiting.abort(), PATIENCE_MS)
  const answers = await fetch('/api/health', { cache: 'no-store', signal: waiting.signal }).then(
    (answer) => answer.ok,
    () => false,
  )
  window.clearTimeout(timer)
  return answers
}
