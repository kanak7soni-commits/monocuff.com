/*
 * The page behind an open window (a drawer, the search, an enlarged photograph) does not scroll. Where the scroll bar takes
 * room of its own (Windows, or a Mac with a mouse), the page keeps that room while the bar is gone: it would otherwise move
 * sideways as the window opens, and back as it closes.
 */

/** One window can open from inside another: the page is let go of with the last. */
let holding = 0
let before = { overflow: '', paddingRight: '' }

/** Holds the page, and answers how to let go of it (once, however often it is called). */
export function holdPage(): () => void {
  const html = document.documentElement
  const { body } = document
  if (++holding === 1) {
    const scrollBar = window.innerWidth - html.clientWidth
    before = { overflow: html.style.overflow, paddingRight: body.style.paddingRight }
    html.style.overflow = 'hidden'
    if (scrollBar > 0) body.style.paddingRight = `${scrollBar}px`
  }
  let held = true
  return () => {
    if (!held) return
    held = false
    if (--holding > 0) return
    html.style.overflow = before.overflow
    body.style.paddingRight = before.paddingRight
  }
}
