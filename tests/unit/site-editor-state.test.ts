import { describe, expect, it } from 'vitest'
import { changeEditor, openEditor, type EditorState } from '@/lib/site/editor-state'

/*
 * What an editor holds while staff type and saves come back (useDocumentState in
 * src/ui/admin/DraftBar). A save answers for what it was sent with, and for nothing typed since.
 */

type Words = { title: string; updated?: string }

const type = (state: EditorState<Words>, title: string) => changeEditor(state, { type: 'changed', next: (words) => ({ ...words, title }) })
const save = (state: EditorState<Words>, sent: EditorState<Words>, version: number) => changeEditor(state, { type: 'saved', version, sent: sent.value, sentAt: sent.changes })

describe('what an editor holds', () => {
  const opened = openEditor<Words>({ title: 'As stored' }, 3)

  it('is unsaved from the first change, and saved again when the save comes back', () => {
    expect(opened).toMatchObject({ value: { title: 'As stored' }, version: 3, loaded: 3, edited: false })
    const typed = type(opened, 'Typed')
    expect(typed).toMatchObject({ value: { title: 'Typed' }, version: 3, edited: true })
    expect(save(typed, typed, 4)).toMatchObject({ value: { title: 'Typed' }, version: 4, loaded: 3, edited: false })
  })

  it('keeps words typed while a save is on its way as unsaved, on the new version', () => {
    const sent = type(opened, 'First sentence.')
    const after = save(type(sent, 'First sentence. Second.'), sent, 4)
    expect(after).toMatchObject({ value: { title: 'First sentence. Second.' }, version: 4, edited: true })
    // They are saved with the next save, which is not refused as a conflict with oneself.
    expect(save(after, after, 5)).toMatchObject({ value: { title: 'First sentence. Second.' }, version: 5, edited: false })
  })

  it('does the same for a field that keeps its own value, and for words typed while an unchanged draft was being published', () => {
    const sent = changeEditor(opened, { type: 'changed' })
    expect(save(changeEditor(sent, { type: 'changed' }), sent, 4)).toMatchObject({ value: { title: 'As stored' }, version: 4, edited: true })
    expect(save(type(opened, 'Typed since'), opened, 4)).toMatchObject({ value: { title: 'Typed since' }, version: 4, edited: true })
  })

  it('takes what the save itself changed without losing what was typed, and without calling it unsaved', () => {
    const dated = (words: Words) => ({ ...words, updated: '2026-12-22' })
    const sent = type(opened, 'Typed')
    const saved = { type: 'saved', version: 4, sent: sent.value, sentAt: sent.changes, apply: dated } as const
    expect(changeEditor(sent, saved)).toMatchObject({ value: { title: 'Typed', updated: '2026-12-22' }, edited: false })
    expect(changeEditor(type(sent, 'Typed since'), saved)).toMatchObject({ value: { title: 'Typed since', updated: '2026-12-22' }, edited: true })
  })

  it('opens another stored value afresh: a restored version, or a newer one that reached the page', () => {
    const typed = type(opened, 'Typed')
    const restored = changeEditor(typed, { type: 'replaced', value: { title: 'Restored' }, version: 5 })
    expect(restored).toMatchObject({ value: { title: 'Restored' }, version: 5, loaded: 5, edited: false })
    // The newer version reached the page before the save that made it came back: nothing was typed since, so nothing is unsaved.
    const arrived = changeEditor(opened, { type: 'replaced', value: { title: 'As stored, tidied by the server' }, version: 4 })
    expect(save(arrived, opened, 4)).toMatchObject({ value: { title: 'As stored, tidied by the server' }, version: 4, edited: false })
  })

  it('takes the version another step beside the form gave it, and keeps every word typed as it is, still unsaved', () => {
    // Unpublish with words typed: they are saved on the version it made, not refused as a conflict with oneself.
    const typed = type(opened, 'Typed')
    const moved = changeEditor(typed, { type: 'moved', version: 4 })
    expect(moved).toEqual({ ...typed, version: 4 })
    expect(save(moved, moved, 5)).toMatchObject({ value: { title: 'Typed' }, version: 5, edited: false })
    // Pressed while a save is on its way: what was sent is saved when it comes back, and what was typed since is not.
    const since = type(moved, 'Typed since')
    expect(save(since, typed, 5)).toMatchObject({ value: { title: 'Typed since' }, version: 5, edited: true })
    // With nothing typed there is nothing unsaved, and the fields that keep their own value stay as they are.
    expect(changeEditor(opened, { type: 'moved', version: 4 })).toMatchObject({ version: 4, loaded: 3, edited: false })
  })

  it('knows what is stored under the words typed, for putting them back into a version somebody else saved since', () => {
    expect(opened.stored).toEqual({ title: 'As stored' })
    const sent = type(opened, 'Sent')
    expect(sent.stored).toEqual({ title: 'As stored' })
    // Typed while the save was on its way: what was sent is stored, what was typed since is not.
    expect(save(type(sent, 'Typed since'), sent, 4)).toMatchObject({ stored: { title: 'Sent' }, value: { title: 'Typed since' } })
    const dated = (words: Words) => ({ ...words, updated: '2026-12-22' })
    expect(changeEditor(sent, { type: 'saved', version: 4, sent: sent.value, sentAt: sent.changes, apply: dated }).stored).toEqual({ title: 'Sent', updated: '2026-12-22' })
    // A version that reached the page before the answer is as the server keeps it; another step's leaves the words alone.
    const arrived = changeEditor(sent, { type: 'replaced', value: { title: 'Sent, tidied' }, version: 4 })
    expect(arrived.stored).toEqual({ title: 'Sent, tidied' })
    expect(save(arrived, sent, 4).stored).toEqual({ title: 'Sent, tidied' })
    expect(changeEditor(sent, { type: 'moved', version: 5 }).stored).toEqual({ title: 'As stored' })
  })

  it('never goes back to an earlier version', () => {
    expect(save(opened, opened, 2).version).toBe(3)
    expect(changeEditor(opened, { type: 'moved', version: 2 }).version).toBe(3)
    expect(changeEditor(opened, { type: 'replaced', value: { title: 'Older' }, version: 2 }).version).toBe(3)
  })
})
