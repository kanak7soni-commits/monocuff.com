/**
 * Awaits answers for a while only. A database that takes connections and says nothing (its host is stuck, a firewall
 * swallows the words) would hold up every page and picture of the shop until the connection is given up, although
 * most of them lie ready. So whoever asks waits until nothing has been answered for `patience` milliseconds, counted from the
 * first question without an answer, and goes on with what is `known`. Any answer, a refusal too, starts the count anew.
 */
export function goodTime(patience: number): <T>(answer: Promise<T>, known: () => T) => Promise<T> {
  let silentSince: number | null = null
  return (answer, known) => {
    silentSince ??= Date.now()
    const answered = answer.finally(() => {
      silentSince = null
    })
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<ReturnType<typeof known>>((resolve) => {
      timer = setTimeout(() => resolve(known()), Math.max(0, silentSince! + patience - Date.now()))
    })
    return Promise.race([answered, late]).finally(() => clearTimeout(timer))
  }
}
