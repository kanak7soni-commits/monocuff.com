import { execSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { contact, variant } from './office-orders'
import { guestRef } from '@/lib/admin-customers'
import { signInStaff } from '@/server/admin/auth'
import type { StaffRole } from '@/server/admin/permissions'
import { titleOf } from '@/server/admin/titles'
import { addToBag, getCart } from '@/server/cart'
import { db } from '@/server/db/client'
import { categories, staff, users } from '@/server/db/schema'

/*
 * Names that tell two things apart when they are heard one after the other, or read in the tabs of a browser: the items
 * of a bag, and the office's pages.
 */

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: { ...process.env }, stdio: 'pipe' })
})

describe('the items of a bag', () => {
  const titles = async () => (await getCart())!.lines.map(({ title }) => title)

  it('are named by their colour, and by their size too while two sizes of one colour are in the bag', async () => {
    await asBrowser(newBrowser(), async () => {
      const add = async (colour: string, size: string) => expect(await addToBag((await variant('the-oxford-shirt', colour, size)).id)).toMatchObject({ ok: true })
      await add('White', 'M')
      expect(await titles()).toEqual(['The Oxford Shirt in White'])
      await add('Sky', 'M')
      expect(await titles()).toEqual(['The Oxford Shirt in White', 'The Oxford Shirt in Sky'])
      await add('White', 'L')
      expect(await titles()).toEqual(['The Oxford Shirt in White in size M (40)', 'The Oxford Shirt in Sky', 'The Oxford Shirt in White in size L (42)'])
    })
  })
})

describe('the title of an office page', () => {
  const office = {} as Record<StaffRole, Browser>
  beforeAll(async () => {
    for (const [role, email] of [['owner', 'priya@stitchford.com'], ['assistant', 'neha@stitchford.com']] as const) {
      office[role] = newBrowser()
      expect(await asBrowser(office[role], () => signInStaff(email, 'stitchford-office-2026'))).toMatchObject({ ok: true })
    }
  })
  const title = (as: Browser, ...about: Parameters<typeof titleOf>) => asBrowser(as, async () => (await titleOf(...about)).title)

  it('names the product, the size, the category or the person the page is about', async () => {
    const { owner } = office
    expect(await title(owner, 'product', 'the-oxford-shirt', 'Product')).toBe('The Oxford Shirt')
    expect(await title(owner, 'size', String((await variant('the-oxford-shirt', 'White', 'M')).id), 'Stock history', (name) => `Stock of ${name}`)).toBe('Stock of The Oxford Shirt in White, size M')
    const [category] = await db.select().from(categories).where(eq(categories.slug, 'oxford-shirts'))
    expect(await title(owner, 'category', String(category!.id), 'Category', (name) => `${name}, category`)).toBe('Oxford shirts, category')
    const [neha] = await db.select().from(staff).where(eq(staff.email, 'neha@stitchford.com'))
    expect(await title(owner, 'staff', neha!.id, 'Staff member')).toBe(neha!.name)
    const [customer] = await db.select().from(users).where(eq(users.email, 'ananya.rao@gmail.com'))
    expect(await title(owner, 'customer', customer!.id, 'Customer', (name) => `${name}, customer`)).toBe(`${customer!.name}, customer`)
  })

  it('says only what kind of page it is where there is no such thing, however its address was mistyped', async () => {
    for (const ref of ['0', '999999', '1.5', '99999999999999999999', 'twelve', '%20', "1' or 1=1"]) {
      expect(await title(office.owner, 'category', ref, 'Category'), ref).toBe('Category')
      expect(await title(office.owner, 'staff', ref, 'Staff member'), ref).toBe('Staff member')
      expect(await title(office.owner, 'customer', ref, 'Customer'), ref).toBe('Customer')
    }
    expect(await title(office.owner, 'product', 'no-such-shirt', 'Product')).toBe('Product')
    expect(await title(office.owner, 'customer', guestRef(contact().mobile), 'Customer')).toBe('Customer')
  })

  it('gives no name away to somebody who may not see the page, or is not signed in', async () => {
    const [priya] = await db.select().from(staff).where(eq(staff.email, 'priya@stitchford.com'))
    expect(await title(office.assistant, 'staff', priya!.id, 'Staff member')).toBe('Staff member')
    const [customer] = await db.select().from(users).where(eq(users.email, 'ananya.rao@gmail.com'))
    expect(await title(newBrowser(), 'customer', customer!.id, 'Customer')).toBe('Customer')
    expect(await title(newBrowser(), 'product', 'the-oxford-shirt', 'Product')).toBe('Product')
  })
})
