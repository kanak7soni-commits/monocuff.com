import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { findPlaces, OFFICE_PLACES, placesFor } from '@/lib/office-finder'
import { EMAIL_SETTINGS_LABEL } from '@/lib/site/messages'
import { WORDING_PARTS } from '@/lib/site/wording'
import { ADMIN_SECTIONS } from '@/server/admin/permissions'

const OFFICE = 'src/app/(admin)/admin/(office)'

/** Everything written in the files of a screen, with the words its files take from elsewhere. */
function sourceOf(folder: string): string {
  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx'))
  return files.map((file) => readFileSync(path.join(folder, file), 'utf8')).join('\n')
}
const ELSEWHERE = [EMAIL_SETTINGS_LABEL, ...WORDING_PARTS.map((part) => part.title)]
const folderOf = (href: string) => path.join(OFFICE, href.split('#')[0]!.replace(/^\/admin/, ''))

const first = (query: string, role: 'owner' | 'manager' | 'assistant' = 'owner') => findPlaces(placesFor(role), query)[0]?.href

describe('the places Find a setting knows', () => {
  it('are all in the office, under the names they have there', () => {
    const sources = new Map<string, string>()
    for (const place of OFFICE_PLACES) {
      const folder = folderOf(place.href)
      expect(existsSync(path.join(folder, 'page.tsx')), place.href).toBe(true)
      const id = place.href.split('#')[1]
      if (!sources.has(folder)) sources.set(folder, sourceOf(folder))
      const source = sources.get(folder)!
      if (id?.startsWith('setting-')) {
        const names = [...source.matchAll(/\bname="([^"]+)"/g)].map((match) => `setting-${match[1]!.replace(/\./g, '-')}`)
        expect(names, place.href).toContain(id)
      } else if (id?.startsWith('wording-')) {
        expect(WORDING_PARTS.map((part) => `wording-${part.key}`)).toContain(id)
      } else if (id) {
        expect(source, place.href).toContain(`id="${id}"`)
      }
      if (id || !ADMIN_SECTIONS.some((section) => section.href === place.href)) {
        expect(source.includes(place.label) || ELSEWHERE.includes(place.label), `${place.label} on ${place.href}`).toBe(true)
      }
    }
    expect(new Set(OFFICE_PLACES.map((place) => place.href)).size).toBe(OFFICE_PLACES.length)
  })

  it('miss no screen of Site and Settings, and no part of a Settings screen or of the standard wording', () => {
    const listed = OFFICE_PLACES.map((place) => place.href)
    for (const part of WORDING_PARTS) expect(listed, part.key).toContain(`/admin/site/wording#wording-${part.key}`)
    for (const group of ['site', 'settings']) {
      const pages = readdirSync(path.join(OFFICE, group), { recursive: true, encoding: 'utf8' })
        // An old address that only leads to another screen is not one of its own.
        .filter((file) => file.endsWith('page.tsx') && !readFileSync(path.join(OFFICE, group, file), 'utf8').includes('  redirect('))
        .map((file) => path.join('/admin', group, path.dirname(file)).replace(/\/$/, ''))
        // The pages of one collection, story or photograph, and those that only add one, are reached from their screen.
        .filter((href) => !/\[|\/new$/.test(href) && href !== `/admin/${group}`)
      for (const href of pages) expect(listed, href).toContain(href)
    }
    for (const section of ADMIN_SECTIONS) expect(listed).toContain(section.href)
    for (const section of ADMIN_SECTIONS.filter((s) => s.href.startsWith('/admin/settings/'))) {
      // What customers see while the shop is not open is on the screen only then: its fields lead to the screen itself.
      const parts = [...sourceOf(folderOf(section.href)).matchAll(/<Section\s+id="([^"]+)"/g)].map((match) => match[1]!).filter((id) => !id.startsWith('status-') && id !== 'store-one-side')
      for (const id of parts) expect(listed, id).toContain(`${section.href}#${id}`)
    }
  })
})

describe('findPlaces', () => {
  it('leads from the owner’s own words to the field', () => {
    expect(first('free delivery')).toBe('/admin/settings/policies#setting-freeDeliveryFrom')
    expect(first('free shipping')).toBe('/admin/settings/policies#setting-freeDeliveryFrom')
    expect(first('holiday')).toBe('/admin/settings/delivery#setting-holidays')
    expect(first('GSTIN')).toBe('/admin/settings/contact#setting-gstin')
    expect(first('logo')).toBe('/admin/settings/store#store-logo')
    expect(first('invoice number')).toBe('/admin/settings/contact#next-invoice-number')
    expect(first('cash on delivery')).toBe('/admin/settings/policies#policies-cod')
    expect(first('COD')).toBe('/admin/settings/policies#policies-cod')
    expect(first('change the return window')).toBe('/admin/settings/policies#setting-returnDays')
    expect(first('coupon')).toBe('/admin/discounts')
    expect(first('close the shop')).toBe('/admin/settings/status')
    expect(first('instagram')).toBe('/admin/site/menus#menus-social')
    expect(first('phone number')).toBe('/admin/settings/contact#setting-clientServices-phone')
    expect(first('button label')).toBe('/admin/site/wording')
    for (const words of ['thank you', 'order confirmation', 'what happens next']) expect(first(words), words).toBe('/admin/site/wording#wording-order')
    for (const words of ['track an order', 'track order']) expect(first(words), words).toBe('/admin/site/wording#wording-track')
  })

  it('knows the words read on a product page and on the home page', () => {
    for (const words of ['badge', 'bestseller', 'new season badge', 'made in india', 'composition', 'country of origin', 'care instructions', 'technical drawing', 'complete the look', 'fabric details']) {
      expect(first(words), words).toBe('/admin/products')
    }
    expect(first('recommended size')).toBe('/admin/size-guide')
    expect(first('product type')).toBe('/admin/categories')
    expect(first('why choose')).toBe('/admin/site/home#home-sections')
  })

  it('names every screen where a title for Google is edited, the home page’s first', () => {
    const labels = findPlaces(OFFICE_PLACES, 'google title').map((place) => place.label)
    expect(labels.slice(0, 2)).toContain('Title after the store name')
    for (const screen of ['Products', 'Fabrics', 'Collections', 'Pages', 'Journal']) expect(labels, screen).toContain(screen)
  })

  it('needs every word, and finds a place by where it is too', () => {
    expect(findPlaces(OFFICE_PLACES, 'logo holiday')).toEqual([])
    expect(findPlaces(OFFICE_PLACES, '  ')).toEqual([])
    expect(findPlaces(OFFICE_PLACES, 'xylophone')).toEqual([])
    expect(first('grievance email')).toBe('/admin/settings/contact#setting-grievanceOfficer-email')
    expect(findPlaces(OFFICE_PLACES, 'delivery')).toHaveLength(10)
  })

  it('offers only what the role may open', () => {
    expect(first('staff')).toBe('/admin/staff')
    for (const role of ['manager', 'assistant'] as const) {
      const hrefs = placesFor(role).map((place) => place.href)
      expect(hrefs).not.toContain('/admin/staff')
      expect(hrefs).not.toContain('/admin/history')
      expect(hrefs).toContain('/admin/settings/contact#setting-gstin')
    }
    const assistant = placesFor('assistant').map((place) => place.href)
    for (const href of ['/admin/sales', '/admin/newsletter', '/admin/orders/new', '/admin/orders/gst', '/admin/products/new', '/admin/products/spreadsheet']) {
      expect(assistant).not.toContain(href)
      expect(placesFor('manager').map((place) => place.href)).toContain(href)
    }
  })
})
