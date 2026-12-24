import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { detailsFromForm, productDetailsSchema } from '@/lib/admin-products'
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

  it('of a product too: a note that fills its field fits, however many lines it has', () => {
    // 300 characters as the field counts them, in 20 lines: 319 as the browser sends them.
    const note = Array.from({ length: 20 }, () => 'Slim fit, true.').join('\n').slice(0, 300).padEnd(300, '.')
    const details = (typed: string) =>
      productDetailsSchema.safeParse(detailsFromForm(sent([['name', 'The Camp Shirt'], ['categoryId', '1'], ['sizeSystem', 'shirt'], ['gstKind', 'apparel'], ['fit', typed.replaceAll('\n', '\r\n')], ['description', 'One.\r\n\r\nTwo,\r\non two lines.']])))
    expect(note).toHaveLength(300)
    expect(details(note).data).toMatchObject({ fit: note, description: ['One.', 'Two,\non two lines.'] })
    expect(details(`${note}.`).error?.issues.map((issue) => issue.path.join('.'))).toEqual(['fit'])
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
