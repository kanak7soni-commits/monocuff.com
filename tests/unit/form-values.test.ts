import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { formValues, textFields } from '@/lib/form-values'

/*
 * What an office form was sent with. A browser sends the line break of a text area as two characters and its
 * count (and `maxlength`) reads it as one, so a note that says it fits was refused as too long.
 */
const sent = (fields: [string, string | File][]) => {
  const form = new FormData()
  for (const [name, value] of fields) form.append(name, value)
  return form
}

describe('the fields of a form', () => {
  it('are read with a line break as one character, as their count reads it', () => {
    const typed = Array.from({ length: 20 }, (_, line) => `Line ${line + 1} of the note`).join('\n')
    const form = sent([['note', typed.replaceAll('\n', '\r\n')]])
    expect(formValues(form).note).toBe(typed)
    expect(textFields(form).note).toBe(typed)
    expect(textFields(form).note).toHaveLength(typed.length)
  })

  it('of one name: the last of every kind, or the first of the text alone', () => {
    const file = new File(['x'], 'shirt.jpg')
    const form = sent([['size', 'M'], ['size', 'L'], ['photo', file]])
    expect(formValues(form)).toMatchObject({ size: 'L' })
    expect(formValues(form).photo).toBeInstanceOf(File)
    expect(textFields(form)).toEqual({ size: 'M' })
  })

  it('are read in this one way by every office action', () => {
    const folder = join(process.cwd(), 'src', 'app', 'actions', 'admin')
    const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.ts'))
    expect(files.length).toBeGreaterThan(20)
    expect(files.filter((name) => /Object\.fromEntries\(form\)|of form\)/.test(readFileSync(join(folder, name), 'utf8')))).toEqual([])
  })
})
