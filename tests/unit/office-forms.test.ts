import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { OfficeForm, WhenReady } from '@/ui/admin/OfficeForm'

/** Every component of the office, comments left out. */
const files = ['src/app/(admin)', 'src/ui/admin'].flatMap((root) =>
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.tsx'))
    .map((name) => ({ file: join(root, name), code: readFileSync(join(root, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '') })),
)

/** The opening tags of a component or element, with their attributes. */
function tags(code: string, name: string): string[] {
  return [...code.matchAll(new RegExp(`<${name}\\b`, 'g'))].map(({ index }) => {
    let depth = 0
    for (let at = index; at < code.length; at += 1) {
      if (code[at] === '{') depth += 1
      else if (code[at] === '}') depth -= 1
      else if (code[at] === '>' && depth === 0) return code.slice(index, at + 1)
    }
    return code.slice(index)
  })
}

describe('a field typed into before the page is ready', () => {
  it('cannot be: the HTML the server sends holds the form still', () => {
    const field = createElement('input', { name: 'sundays', defaultValue: 'Closed' })
    const html = renderToString(createElement(OfficeForm, { className: 'form' }, field))
    expect(html).toMatch(/^<form [^>]*inert="" class="form [^"]*waiting[^"]*">/)
    expect(renderToStaticMarkup(createElement(WhenReady, null, field))).toMatch(/^<div inert="" class="[^"]*">/)
  })

  it('is not filled in by the browser either: opened anew by Back, a form shows what it works with', () => {
    expect(renderToString(createElement(OfficeForm, { className: 'form' }))).toMatch(/^<form autocomplete="off" /i)
    // Nor a field that belongs to a form of its own: `autoComplete` of a form counts for those inside it.
    expect(files.flatMap(({ file, code }) => tags(code, 'OfficeForm').filter((tag) => tag.includes('autoComplete')).map(() => file))).toEqual([])
  })

  it('holds for every form of the office that React handles', () => {
    expect(files.length).toBeGreaterThan(150)
    expect(files.flatMap(({ code }) => tags(code, 'OfficeForm')).length).toBeGreaterThan(35)
    // Find a setting's own field is in a dialog, which only a page that is ready opens; its button is a link to Settings until then.
    // Sign out has no field, and the browser sends it by itself until the page is ready.
    const plain = files.filter(({ file }) => !/OfficeForm|FindSetting|SignOutForm/.test(file)).flatMap(({ file, code }) => tags(code, 'form').filter((tag) => tag.includes('onSubmit')).map(() => file))
    expect(plain, 'use OfficeForm (src/ui/admin/OfficeForm)').toEqual([])
  })

  it('loses nothing: no handler reads currentTarget in a state updater, which may run after React has cleared it', () => {
    const late = files.flatMap(({ file, code }) =>
      [...code.matchAll(/\bset[A-Z]\w*\(\s*\(?[\w\s{},:]*\)?\s*=>/g)].flatMap(({ index }) => {
        let depth = 0
        for (let at = code.indexOf('(', index); at < code.length; at += 1) {
          if (code[at] === '(') depth += 1
          else if (code[at] === ')' && --depth === 0) return code.slice(index, at).includes('currentTarget') ? [`${file}: ${code.slice(index, at + 1)}`] : []
        }
        return []
      }),
    )
    expect(late, 'read the value first, then set it').toEqual([])
  })

  it('holds for the ticks and buttons that stand outside a form', () => {
    const outside = ['src/ui/admin/OrderTicks/index.tsx', 'src/ui/admin/CourierPaymentForm/index.tsx', 'src/ui/admin/DraftBar/index.tsx', 'BulkActions.tsx']
    for (const name of outside) expect(files.find(({ file }) => file.endsWith(name))?.code, name).toContain('<WhenReady>')
  })

  it('holds for every field that takes a file: one chosen before the page is ready would be named there, and never sent', () => {
    /** Whether what begins here stands inside a component of this name. */
    const inside = (before: string, name: string) => (before.match(new RegExp(`<${name}\\b`, 'g'))?.length ?? 0) > (before.match(new RegExp(`</${name}>`, 'g'))?.length ?? 0)
    const early = files.flatMap(({ file, code }) => [...code.matchAll(/type="file"/g)].flatMap(({ index }) => (['OfficeForm', 'WhenReady'].some((name) => inside(code.slice(0, index), name)) ? [] : [file])))
    // The photograph library's window and "Replace" open only on a page that is ready; the logo's fields are part of the form of Store details.
    expect(early.map((file) => file.split('/').at(-1)).sort()).toEqual(['BrandFileField.tsx', 'Photographs.tsx', 'UploadPhoto.tsx'])
    expect(files.find(({ file }) => file.endsWith('StoreEditor.tsx'))?.code).toContain('<SettingsForm')
  })
})
