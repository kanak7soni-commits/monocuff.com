import { readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { bodyForStaff, countLabel, formatDay, formatStamp } from '@/lib/admin-format'
import { ADMIN_HOME, adminPageOf, adminSignInHref, isAdminPath, isInSection, safeAdminPath } from '@/lib/admin-paths'
import { dateParam, hrefWith, lastPage, oneOf, pageParam, pageWindow, param, sortParam } from '@/lib/admin-query'
import { invalid, outcomeLine, refusalSummary, refused } from '@/lib/admin-result'
import { rowIdIn } from '@/lib/ids'
import { decoyPasswordCheck, hashPassword, verifyPassword } from '@/lib/password'
import { generateStaffPassword, staffEmailSchema, staffNameSchema, staffPasswordSchema, staffRoleSchema } from '@/lib/staff-account'
import { statusChip, statusOptions, stockStatus } from '@/ui/admin/StatusChip'

/* The office's pure helpers: where sign-in may return to, list state in the address, words and statuses. */

describe('where the office sign-in returns to', () => {
  it('follows paths in the office', () => {
    expect(safeAdminPath('/admin/orders?status=confirmed&page=2')).toBe('/admin/orders?status=confirmed&page=2')
    expect(safeAdminPath('/admin')).toBe('/admin')
    expect(safeAdminPath(['/admin/stock'])).toBe('/admin/stock')
  })

  it('never leaves the office or the site', () => {
    for (const unsafe of [
      '//evil.example/admin',
      '/\\evil.example',
      'https://evil.example/admin',
      '/\t/evil.example',
      '/./admin/../..//evil.example',
      '/account',
      '/administer',
      '/admin/sign-in',
      '/admin/sign-in?next=/admin',
      '/admin/sign-out',
      'javascript:alert(1)',
      '',
      null,
      42,
    ]) {
      expect(safeAdminPath(unsafe), String(unsafe)).toBe(ADMIN_HOME)
    }
  })

  it('writes the sign-in address with next only when it is somewhere else', () => {
    expect(adminSignInHref('/admin/orders/SF-0421')).toBe('/admin/sign-in?next=%2Fadmin%2Forders%2FSF-0421')
    expect(adminSignInHref('/admin')).toBe('/admin/sign-in')
    expect(adminSignInHref(null)).toBe('/admin/sign-in')
    expect(adminSignInHref('//evil.example')).toBe('/admin/sign-in')
  })

  it('goes to the page a file is downloaded from, with its filters, and never to the file', () => {
    for (const [file, page] of [
      ['/admin/orders/export?status=packed&q=iyer', '/admin/orders?status=packed&q=iyer'],
      ['/admin/orders/gst/export?month=2026-11', '/admin/orders/gst?month=2026-11'],
      ['/admin/products/spreadsheet/file?q=oxford', '/admin/products/spreadsheet?q=oxford'],
      ['/admin/customers/919876543210/data', '/admin/customers/919876543210'],
    ]) {
      expect(adminPageOf(file!)).toBe(page)
    }
    for (const page of ['/admin', '/admin/orders?status=packed', '/admin/orders/SF-0421', '/admin/export', '/admin/customers/data']) expect(adminPageOf(page)).toBe(page)
  })

  it('tells office paths and sections apart', () => {
    expect(isAdminPath('/admin')).toBe(true)
    expect(isAdminPath('/admin/orders')).toBe(true)
    expect(isAdminPath('/administer')).toBe(false)
    expect(isInSection('/admin', '/admin/orders')).toBe(false)
    expect(isInSection('/admin', '/admin/')).toBe(true)
    expect(isInSection('/admin/orders', '/admin/orders/SF-0421')).toBe(true)
    expect(isInSection('/admin/orders', '/admin/ordersx')).toBe(false)
  })
})

describe('list state in the address', () => {
  const params = { q: '  SF-0421 ', status: 'packed', bad: 'nope', dir: 'desc', sort: 'total', page: '3', from: '2026-10-01', to: '2026-02-30' }

  it('reads parameters, keeping only allowed values and real days', () => {
    expect(param(params, 'q')).toBe('SF-0421')
    expect(param({ q: ['a', 'b'] }, 'q')).toBe('a')
    expect(param({ q: '   ' }, 'q')).toBeUndefined()
    expect(param({ q: 'x'.repeat(500) }, 'q')).toHaveLength(200)
    // The null character, which the database refuses, is nobody's search.
    expect(param({ q: 'linen\0 shirt' }, 'q')).toBe('linen shirt')
    expect(param({ q: '\0' }, 'q')).toBeUndefined()
    expect(oneOf(params, 'status', ['confirmed', 'packed'])).toBe('packed')
    expect(oneOf(params, 'bad', ['confirmed', 'packed'])).toBeUndefined()
    expect(dateParam(params, 'from')).toBe('2026-10-01')
    expect(dateParam(params, 'to')).toBeUndefined()
    expect(dateParam({ from: '1/10/2026' }, 'from')).toBeUndefined()
  })

  it('reads the row an address names', () => {
    expect(rowIdIn('12')).toBe(12)
    for (const segment of ['', '0', '-1', '1.5', '1e3', ' 12', '0x1f', 'new', '2147483648', '99999999999999999999']) expect(rowIdIn(segment), segment).toBeNull()
  })

  it('reads the page and the sort, falling back safely', () => {
    expect(pageParam(params)).toBe(3)
    expect(pageParam({ page: '0' })).toBe(1)
    expect(pageParam({ page: '-2' })).toBe(1)
    expect(pageParam({ page: '2.5' })).toBe(1)
    expect(pageParam({ page: '99999999' })).toBe(10_000)
    expect(sortParam(params, ['placed', 'total'], { key: 'placed', dir: 'desc' })).toEqual({ key: 'total', dir: 'desc' })
    expect(sortParam({ sort: 'id; drop table' }, ['placed', 'total'], { key: 'placed', dir: 'desc' })).toEqual({ key: 'placed', dir: 'desc' })
    expect(sortParam({ sort: 'placed' }, ['placed'], { key: 'placed', dir: 'desc' })).toEqual({ key: 'placed', dir: 'asc' })
    expect(pageWindow(3, 50)).toEqual({ offset: 100, limit: 50 })
    expect(lastPage(0, 50)).toBe(1)
    expect(lastPage(101, 50)).toBe(3)
  })

  it('writes links that change one thing and go back to the first page', () => {
    expect(hrefWith('/admin/orders', { status: 'packed', page: '3' }, { sort: 'total', dir: 'desc' })).toBe('/admin/orders?status=packed&sort=total&dir=desc')
    expect(hrefWith('/admin/orders', { status: 'packed', page: '3' }, { page: 4 })).toBe('/admin/orders?status=packed&page=4')
    expect(hrefWith('/admin/orders', { status: 'packed' }, { page: 1 })).toBe('/admin/orders?status=packed')
    expect(hrefWith('/admin/orders', { status: 'packed' }, { status: null })).toBe('/admin/orders')
  })
})

describe('words', () => {
  const now = new Date('2026-10-29T05:30:00Z') // 11 am IST, Thursday 29 October

  it('writes times in the house style, in IST', () => {
    expect(formatStamp(new Date('2026-10-29T04:42:00Z'), now)).toBe('Today, 10:12 am')
    expect(formatStamp(new Date('2026-10-28T11:05:00Z'), now)).toBe('Yesterday, 4:35 pm')
    expect(formatStamp(new Date('2026-10-27T08:20:00Z'), now)).toBe('Tuesday 27 October, 1:50 pm')
    expect(formatStamp(new Date('2026-10-02T06:30:00Z'), now)).toBe('2 October, 12 noon')
    expect(formatStamp(new Date('2025-06-03T05:30:00Z'), now)).toBe('3 June 2025, 11 am')
    expect(formatDay(new Date('2026-10-28T20:00:00Z'), now)).toBe('Today')
  })

  it('counts with the right noun', () => {
    expect(countLabel(1, 'order')).toBe('1 order')
    expect(countLabel(1312, 'order')).toBe('1,312 orders')
    expect(countLabel(2, 'address', 'addresses')).toBe('2 addresses')
  })

  it('never shows staff a customer’s sign-in code', () => {
    expect(bodyForStaff('sign-in-code', '482913 is your sign-in code. It expires in 10 minutes.')).toBe('•••••• is your sign-in code. It expires in 10 minutes.')
    expect(bodyForStaff('order-confirmation', 'Your order SF-0421 is confirmed.')).toBe('Your order SF-0421 is confirmed.')
  })
})

describe('statuses', () => {
  it('names every status in words, with a tone', () => {
    expect(statusChip('order', 'confirmed')).toEqual({ label: 'To pack', tone: 'attention' })
    expect(statusChip('payment', 'refund_due')).toEqual({ label: 'Refund due', tone: 'negative' })
    expect(statusChip('stock', 'sold_out')).toEqual({ label: 'Out of stock', tone: 'negative' })
    expect(statusChip('return', 'pickup_scheduled')).toEqual({ label: 'Pickup scheduled', tone: 'attention' })
    expect(statusChip('order', 'something_new')).toEqual({ label: 'Something new', tone: 'neutral' })
    expect(statusOptions('product')).toEqual([
      { value: 'draft', label: 'Draft' },
      { value: 'active', label: 'Published' },
      { value: 'archived', label: 'Archived' },
    ])
  })

  it('covers every order, payment and return status in the database', async () => {
    const schema = await import('@/server/db/schema')
    for (const value of schema.orderStatusEnum.enumValues) expect(statusOptions('order').map((o) => o.value)).toContain(value)
    for (const value of schema.paymentStatusEnum.enumValues) expect(statusOptions('payment').map((o) => o.value)).toContain(value)
    for (const value of schema.returnStatusEnum.enumValues) expect(statusOptions('return').map((o) => o.value)).toContain(value)
    for (const value of schema.paymentAttemptStatusEnum.enumValues) expect(statusOptions('attempt').map((o) => o.value)).toContain(value)
    for (const value of schema.productStatusEnum.enumValues) expect(statusOptions('product').map((o) => o.value)).toContain(value)
    for (const value of schema.refundStatusEnum.enumValues) expect(statusOptions('refund').map((o) => o.value)).toContain(value)
  })

  it('calls three or fewer low stock, and none sold out', () => {
    expect(stockStatus(0, 3)).toBe('sold_out')
    expect(stockStatus(-1, 3)).toBe('sold_out')
    expect(stockStatus(3, 3)).toBe('low')
    expect(stockStatus(4, 3)).toBe('in_stock')
  })
})

describe('staff accounts', () => {
  it('checks the details of an account', () => {
    expect(staffEmailSchema.parse('  Priya@Example.IN ')).toBe('priya@example.in')
    expect(staffEmailSchema.safeParse('priya').success).toBe(false)
    expect(staffNameSchema.safeParse('P').success).toBe(false)
    expect(staffPasswordSchema.safeParse('short').success).toBe(false)
    expect(staffPasswordSchema.safeParse('            a').success).toBe(false)
    expect(staffPasswordSchema.safeParse('stitchford-office-2026').success).toBe(true)
    expect(staffRoleSchema.safeParse('admin').success).toBe(false)
  })

  it('makes temporary passwords that are long, readable and different each time', () => {
    const made = Array.from({ length: 50 }, generateStaffPassword)
    for (const password of made) {
      expect(password).toMatch(/^[a-hjkmnp-z2-9]{4}(-[a-hjkmnp-z2-9]{4}){3}$/)
      expect(staffPasswordSchema.safeParse(password).success).toBe(true)
    }
    expect(new Set(made).size).toBe(made.length)
  })

  it('hashes passwords with scrypt and a salt, and checks them', async () => {
    const hash = await hashPassword('stitchford-office-2026')
    expect(hash).toMatch(/^scrypt\$[\w+/]+=*\$[\w+/]+=*$/)
    expect(await hashPassword('stitchford-office-2026')).not.toBe(hash)
    expect(await verifyPassword('stitchford-office-2026', hash)).toBe(true)
    expect(await verifyPassword('stitchford-office-2025', hash)).toBe(false)
    expect(await verifyPassword('anything', 'md5$abc')).toBe(false)
    expect(await decoyPasswordCheck('anything')).toBe(false)
  })
})

describe('action results', () => {
  it('turn a schema failure into a message and an error beside each field', () => {
    const parsed = z.object({ awb: z.string().min(8, 'Enter the AWB number.'), amount: z.number({ error: 'Enter an amount.' }) }).safeParse({ awb: '12' })
    expect(parsed.success).toBe(false)
    if (parsed.success) return
    expect(invalid(parsed.error)).toEqual({
      ok: false,
      message: 'Please check the details.',
      fieldErrors: { awb: 'Enter the AWB number.', amount: 'Enter an amount.' },
    })
    expect(refused('Order SF-0421 has already been shipped.')).toEqual({ ok: false, message: 'Order SF-0421 has already been shipped.' })
  })

  it('says each problem once: not again under the form when a field shows it', () => {
    const reason = { reason: 'Choose a reason.' }
    expect(refusalSummary({ ok: false, message: 'Choose a reason.', fieldErrors: reason }, ['reason'])).toBeNull()
    expect(refusalSummary({ ok: false, message: 'Please check the details.', fieldErrors: reason }, ['reason'])).toBe('Please check the details.')
    // A problem no field of the form shows is said under it, with the message.
    expect(refusalSummary({ ok: false, message: 'Please check the details.', fieldErrors: { ...reason, number: 'This order is no longer here.' } }, ['reason'])).toBe('Please check the details. This order is no longer here.')
    expect(refusalSummary({ ok: false, message: 'Choose a reason.', fieldErrors: reason }, [])).toBe('Choose a reason.')
    expect(refusalSummary(refused('Order SF-0421 has already been shipped.'), ['reason'])).toBe('Order SF-0421 has already been shipped.')
  })

  it('names the product of an outcome once, at the start of the sentence or inside it', () => {
    const name = 'The Oxford Shirt'
    expect(outcomeLine({ name, message: 'It has no photograph yet.' })).toBe('The Oxford Shirt: It has no photograph yet.')
    expect(outcomeLine({ name, message: 'The Oxford Shirt is already in Linen shirts.' })).toBe('The Oxford Shirt is already in Linen shirts.')
    expect(outcomeLine({ name, message: 'The price of the Oxford Shirt has changed.' })).toBe('The price of the Oxford Shirt has changed.')
  })
})

describe('the office’s pages', () => {
  const ADMIN = join(__dirname, '..', '..', 'src', 'app', '(admin)', 'admin')
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]))

  it('sit in the (office) group, with the navigation, unless they stand alone in (bare) or are documents to print in (print)', () => {
    const pages = files(ADMIN)
      .filter((f) => /\/(page|route)\.tsx?$/.test(f))
      .map((f) => relative(ADMIN, f))
    expect(pages.length).toBeGreaterThanOrEqual(10)
    const misplaced = pages.filter((p) => !p.startsWith('(office)/') && !p.startsWith('(bare)/') && !p.startsWith('(print)/') && !p.startsWith('(preview)/preview/') && p !== 'sign-out/route.ts')
    expect(misplaced).toEqual([])
    expect(pages.filter((p) => p.startsWith('(bare)/')).sort()).toEqual(['(bare)/password/page.tsx', '(bare)/recover/page.tsx', '(bare)/sign-in/page.tsx'])
    // The office's GST tax invoice (one or several orders'), credit notes and a replacement's delivery note, the packing slips, labels and picking list, printed without the header and navigation.
    expect(pages.filter((p) => p.startsWith('(print)/')).sort()).toEqual([
      '(print)/orders/[number]/credit-notes/[id]/page.tsx',
      '(print)/orders/[number]/delivery-note/page.tsx',
      '(print)/orders/[number]/invoice/page.tsx',
      '(print)/orders/invoices/page.tsx',
      '(print)/orders/labels/page.tsx',
      '(print)/orders/packing-slips/page.tsx',
      '(print)/orders/picking-list/page.tsx',
    ])
    // Staff-only previews of drafts, in the shop's own frame (src/ui/admin/PreviewFrame), all under /admin/preview.
    expect(pages.filter((p) => p.startsWith('(preview)/')).length).toBeGreaterThanOrEqual(1)
  })
})
