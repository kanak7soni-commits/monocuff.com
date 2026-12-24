/*
 * Words read out by a screen reader, and not to be seen: a message, the name of the page just opened, what became of an
 * item once its customer has gone on to the next.
 *
 * An open dialog silences the page behind it, words to be read out included, so they are said inside it. One that is
 * closing takes its words with it ("Tracking update added" came while the dialog of that step still slid away, and
 * nobody heard it): they wait until it has gone.
 */

/** A screen reader speaks a change in a region it knows already. */
const KNOWN_MS = 150
/** Then the words go again, and are not left for it to find a second time. */
const KEPT_MS = 3000
/** What has just been done may be closing its dialog at this moment. */
const SOON_MS = 50

/** The dialog that has the page: the one with the focus, or the last. */
const openDialog = (): HTMLDialogElement | undefined =>
  document.activeElement?.closest<HTMLDialogElement>('dialog:modal') ?? [...document.querySelectorAll<HTMLDialogElement>('dialog:modal')].at(-1)

function regionIn(place: Element): Element | undefined {
  return [...place.children].find((child) => child.matches('[data-said]'))
}

function addRegion(place: Element): void {
  const region = document.createElement('div')
  region.className = 'visually-hidden'
  region.dataset.said = ''
  region.setAttribute('role', 'status')
  // Each message by itself: two that come together are both read out, and neither twice.
  region.setAttribute('aria-atomic', 'false')
  place.append(region)
}

export function sayAloud(words: string): void {
  let waited = 0
  function say() {
    const dialog = openDialog()
    if (dialog?.dataset.state === 'closing' && (waited += SOON_MS) < 1000) return void setTimeout(say, SOON_MS)
    const place = dialog ?? document.body
    const region = regionIn(place)
    if (!region) {
      addRegion(place)
      return void setTimeout(say, KNOWN_MS)
    }
    const line = document.createElement('p')
    line.textContent = words
    region.append(line)
    setTimeout(() => line.remove(), KEPT_MS)
  }
  setTimeout(say, SOON_MS)
}
