import { describe, expect, it } from 'vitest'
import { pressesInARow } from '@/ui/steady-press'

/*
 * Enter pressed again and again, as somebody does who sees no answer yet: the presses after the first were meant for
 * the control that had it, not for the one the page has given the focus to since (src/ui/steady-press.ts).
 */

/** A dialog, and a control in it or outside every dialog. */
const inDialog = () => {
  const dialog = { contains: (control: unknown) => (control as { dialog?: unknown }).dialog === dialog } as unknown as Element
  return () => ({ dialog, closest: () => dialog }) as unknown as Element
}
const onPage = () => ({ closest: () => null }) as unknown as Element

/** Presses each control at its time, and says which of them do something. */
function press(...presses: [control: Element, at: number][]): boolean[] {
  const series = pressesInARow()
  return presses.map(([control, at]) => !series.isOneTooMany(control, at))
}

describe('Enter pressed again and again', () => {
  it('works each time on the same control: one more of an item, a row moved up three times', () => {
    const more = onPage()
    expect(press([more, 0], [more, 90], [more, 180], [more, 5000])).toEqual([true, true, true, true])
  })

  it('does nothing at once on a control the page has moved the focus to, such as the first field of a dialog just opened', () => {
    const [refund, amount] = [onPage(), inDialog()()]
    expect(press([refund, 0], [amount, 300])).toEqual([true, false])
    expect(press([refund, 0], [amount, 499])).toEqual([true, false])
    expect(press([refund, 0], [amount, 600])).toEqual([true, true])
  })

  it('waits longer once a dialog has closed over the control pressed, as the button that opened it has the focus again', () => {
    const [refund, amount] = [onPage(), inDialog()()]
    expect(press([amount, 0], [refund, 300])).toEqual([true, false])
    expect(press([amount, 0], [refund, 900])).toEqual([true, false])
    expect(press([amount, 0], [refund, 1200])).toEqual([true, true])
  })

  it('counts from the closing where the answer took longer than that, and so does a dialog slow to open', () => {
    const [refund, amount] = [onPage(), inDialog()()]
    const series = pressesInARow()
    expect(series.isOneTooMany(amount, 0)).toBe(false)
    series.focusOn(refund, 2500)
    expect(series.isOneTooMany(refund, 2700)).toBe(true)
    expect(series.isOneTooMany(refund, 3400)).toBe(true)
    expect(series.isOneTooMany(refund, 4500)).toBe(false)
    series.focusOn(amount, 6000)
    expect(series.isOneTooMany(amount, 6300)).toBe(true)
    expect(series.isOneTooMany(amount, 6900)).toBe(false)
  })

  it('counts from the press where the focus goes on without a dialog: a screen reader moves it with no key the page is told of', () => {
    const [refund, next] = [onPage(), onPage()]
    const series = pressesInARow()
    expect(series.isOneTooMany(refund, 0)).toBe(false)
    series.focusOn(next, 1000)
    expect(series.isOneTooMany(next, 1100)).toBe(false)
  })

  it('goes by the shorter time within a dialog, from one field to the next', () => {
    const control = inDialog()
    const [code, confirm] = [control(), control()]
    expect(press([code, 0], [confirm, 300])).toEqual([true, false])
    expect(press([code, 0], [confirm, 600])).toEqual([true, true])
  })

  it('does nothing for as long as the presses go on: the time counts from the last of them', () => {
    const [refund, amount] = [onPage(), inDialog()()]
    const onAndOn = Array.from({ length: 20 }, (_, n): [Element, number] => [refund, 400 * (n + 1)])
    expect(press([amount, 0], ...onAndOn)).toEqual([true, ...onAndOn.map(() => false)])
    expect(press([amount, 0], ...onAndOn, [refund, 8000 + 1100]).at(-1)).toBe(true)
  })

  it('ends with another key, a tap or something typed: Tab and Enter works as fast as it is pressed', () => {
    const [amount, confirm] = [inDialog()(), onPage()]
    const series = pressesInARow()
    expect(series.isOneTooMany(amount, 0)).toBe(false)
    series.end()
    expect(series.isOneTooMany(confirm, 80)).toBe(false)
  })
})
