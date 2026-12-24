/**
 * For the `ref` of a bar pinned to the foot of the window while the page scrolls (Add to bag on phones, Save changes).
 * The page is told its height (`--pinned-bar`), which differs with the width and the zoom, so that a field reached with
 * the keyboard comes into view above it (src/app/globals.css) and a message stands above it (src/ui/Toast).
 *
 * In a window so low that the bar would take half of it (a computer at 400 %) the bar gets `data-tall`, for its styles
 * to let it go: it then stands at the end of the page. One that grows while it is used ("Publish on") stays where it is.
 */
export function pinnedBar(bar: HTMLElement | null) {
  if (!bar) return
  const { style } = document.documentElement
  const tell = () => style.setProperty('--pinned-bar', getComputedStyle(bar).position === 'static' ? '0px' : `${bar.offsetHeight}px`)
  function fit() {
    bar!.toggleAttribute('data-tall', bar!.offsetHeight > window.innerHeight / 2)
    tell()
  }
  fit()
  const observer = new ResizeObserver(tell)
  observer.observe(bar)
  window.addEventListener('resize', fit)
  return () => {
    observer.disconnect()
    window.removeEventListener('resize', fit)
    style.removeProperty('--pinned-bar')
  }
}
