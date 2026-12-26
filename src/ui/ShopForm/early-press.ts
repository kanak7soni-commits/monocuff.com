/** The form that has been sent before React answers for it, and with which button. */
export type SentEarly = HTMLFormElement & { sentEarly?: HTMLElement | null }

/** In a form's `onSubmit`: whether it was sent before the page was ready, by somebody who saw the page as it came. */
export const wasSentEarly = (form: HTMLFormElement): boolean => 'sentEarly' in form

/**
 * Runs in the page before any other script (src/app/layout.tsx). The browser would send a form that React does not answer for
 * yet by itself: the page would load again, and everything typed would be gone. The press is kept until the form is ready
 * (`useTypedEarly`), and its button shows that it is waiting. Enter in a field is no press in a form that only its button
 * sends (`onlyByButton`).
 */
export const KEEP_EARLY_PRESS = [
  `addEventListener("submit",function(e){var f=e.target,b=e.submitter;if(f.hasAttribute("data-waits")){e.preventDefault();e.stopImmediatePropagation();f.sentEarly=b;if(b)b.setAttribute("data-sent","")}},true)`,
  `addEventListener("keydown",function(e){var i=e.target,f=i.form;if(e.key==="Enter"&&f&&f.getAttribute("data-waits")==="button"&&i.tagName==="INPUT"&&i.type!=="checkbox"&&i.type!=="radio")e.preventDefault()},true)`,
].join(';')
