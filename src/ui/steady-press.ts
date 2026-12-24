/*
 * A key pressed on, or held down, presses only the control it was meant for.
 *
 * A key held down presses a button about thirty times a second: one long press put five shirts in the bag. And a step
 * confirmed in a dialog gives the focus back to the button that opened it, so whoever kept pressing Enter opened the
 * dialog again with the next press and sent it with the one after: ₹100 was refunded, and then all that was left.
 *
 * So a key held down presses once. And where the page has moved the focus since the last press (a dialog has opened or
 * closed), a press that follows at once was meant for what had it before, and does nothing: neither does the next, until
 * the series has ended. It counts from the press, or from the dialog's opening or closing where the answer took longer.
 * Another key, a tap or a change in a form ends it too, and so does an Enter that the page has answered itself, such as
 * the one that goes from an order's AWB to the next.
 *
 * A double click is one press too, wherever its first half has opened or closed a dialog. The second half fell beside the
 * dialog and closed it again, so that a colleague who double-clicks everything never got to see one; or on a button of
 * the dialog that had come to lie under the pointer.
 */

/** In milliseconds: as a dialog closes over the control that was pressed, and wherever else the page has moved the focus. */
const AFTER_CLOSING = 1000
const AFTER_MOVING = 500

/** What is asked of an element, so that the rule can be tested without a page. */
type Control = Pick<Element, 'closest'>

/** Tells a press that was meant from one too many. */
export function pressesInARow() {
  /** The control pressed last, its dialog, the dialog that has the focus now, and what the wait counts from. */
  let last: { control: Control; dialog: Element | null; now: Element | null; at: number } | null = null
  return {
    isOneTooMany(control: Control, at: number): boolean {
      const moved = last !== null && last.control !== control
      if (moved && at - last!.at < (last!.dialog?.contains(control as Element) === false ? AFTER_CLOSING : AFTER_MOVING)) {
        last!.at = at
        return true
      }
      const dialog = control.closest('dialog')
      last = { control, dialog, now: dialog, at }
      return false
    },
    /** What has the focus now. */
    focusOn(control: Control, at: number) {
      const now = control.closest('dialog')
      if (last && last.now !== now) last = { ...last, now, at }
    },
    end() {
      last = null
    },
  }
}

/** Enter anywhere but where it begins a new line, and the space bar on a button. */
function presses({ key, target, isComposing, ctrlKey, metaKey, altKey }: KeyboardEvent): boolean {
  if (!(target instanceof Element) || isComposing || ctrlKey || metaKey || altKey) return false
  return key === 'Enter' ? !target.closest('textarea') : key === ' ' && Boolean(target.closest('button, summary'))
}

const dialogOf = ({ target }: Event) => (target instanceof Element ? target.closest('dialog') : null)

export function steadyPress(): void {
  const series = pressesInARow()
  let dropped = false
  addEventListener(
    'keydown',
    (event) => {
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return
      if (!presses(event)) return series.end()
      // The space bar held down presses once by itself, as it comes up.
      const held = event.repeat && event.key === 'Enter'
      if (!series.isOneTooMany(event.target as Element, event.timeStamp) && !held) return
      dropped = event.key === ' '
      event.preventDefault()
      event.stopImmediatePropagation()
    },
    true,
  )
  // Firefox presses a button as the space bar comes up, whatever became of its going down.
  addEventListener(
    'keyup',
    (event) => {
      if (event.key !== ' ') return
      if (dropped) event.preventDefault()
      dropped = false
    },
    true,
  )
  addEventListener('focusin', (event) => series.focusOn(event.target as Element, event.timeStamp), true)
  for (const meant of ['pointerdown', 'input']) addEventListener(meant, series.end, true)
  /** The dialog the first press of a double click was made in, if any. */
  let pressedIn: Element | null = null
  const passOver = (event: MouseEvent) => {
    // How often in a row, by the computer's own settings.
    if (event.button !== 0 || event.detail < 2 || dialogOf(event) === pressedIn) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  addEventListener(
    'mousedown',
    (event) => {
      if (event.detail < 2) pressedIn = dialogOf(event)
      passOver(event)
    },
    true,
  )
  addEventListener('click', passOver, true)
  addEventListener('keydown', (event) => {
    if (event.defaultPrevented) series.end()
  })
}
