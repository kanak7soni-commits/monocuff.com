/*
 * Save and preview: the new tab has to be opened by the press itself (a browser refuses one opened
 * later, once the save has answered), so it waits empty until the draft is saved, then shows it. Kept
 * here rather than in the editor, which gives way to the page's own editor when a new page is added.
 */
let waiting: Window | null = null

/** Opens the tab the preview will be shown in. When the browser refuses it, the draft is saved all the same and Preview is offered. */
export function openPreviewTab(): void {
  waiting = window.open('', '_blank')
  if (waiting) waiting.opener = null
}

/** The draft is saved: shows it in the tab that is waiting, when there is one. */
export function showInPreviewTab(href: string): void {
  if (waiting && !waiting.closed) waiting.location.href = new URL(href, window.location.href).href
  waiting = null
}

/** The draft was not saved: the tab closes, and the editor says why. */
export function closePreviewTab(): void {
  waiting?.close()
  waiting = null
}
