/*
 * Links are followed while something is being saved.
 *
 * What is sent to the shop in an asynchronous transition is drawn together with the page as it has become, which is
 * wanted. But until it has ended, React holds every other transition too, the router's among them: a link pressed
 * meanwhile was not followed until the answer was there, and never when none came. The transition is therefore told
 * that it is over as soon as the router sets out for another page (src/instrumentation-client.ts); the work goes on.
 */

const held = new Set<() => void>()

/** The router has set out for another page: a link, a step that opens one, Back. */
export function setOut(): void {
  for (const end of held) end()
  held.clear()
}

/** Settles with the work, or as soon as the router sets out for another page. */
export function unlessLeft(work: Promise<unknown>): Promise<void> {
  return new Promise((resolve, reject) => {
    const end = () => resolve()
    held.add(end)
    void work.then(end, reject).finally(() => held.delete(end))
  })
}
