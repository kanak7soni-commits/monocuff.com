import { execSync } from 'node:child_process'
import { createElement, type ReactNode } from 'react'
import { prerender } from 'react-dom/static'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { place, variant } from './office-orders'
import CustomersPage from '@/app/(admin)/admin/(office)/customers/page'
import CustomerPage from '@/app/(admin)/admin/(office)/customers/[id]/page'
import OverviewPage from '@/app/(admin)/admin/(office)/page'
import { guestRef } from '@/lib/admin-customers'
import { formatINR } from '@/lib/money'
import { signInStaff } from '@/server/admin/auth'
import type { StaffRole } from '@/server/admin/permissions'
import { db } from '@/server/db/client'
import { rateLimitHits } from '@/server/db/schema'

/*
 * What each role is shown in the office, against a real database: the pages themselves are drawn, as
 * the person signed in to them reads them.
 */

// The pages are drawn without a browser, so nothing is mounted for a link or a button to move.
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }) }))

const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }
const office = {} as Record<StaffRole, Browser>

beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: { ...process.env }, stdio: 'pipe' })
  for (const role of ['owner', 'manager', 'assistant'] as const) {
    office[role] = newBrowser()
    expect(await asBrowser(office[role], () => signInStaff(EMAIL[role], 'stitchford-office-2026'))).toMatchObject({ ok: true })
  }
})

beforeEach(async () => {
  await db.delete(rateLimitHits)
})

/** The words of a page, as one role reads them. */
async function pageFor(role: StaffRole, page: () => ReactNode): Promise<string> {
  return asBrowser(office[role], async () => {
    let failed: unknown
    const { prelude } = await prerender(createElement(page), { onError: (error) => void (failed ??= error) })
    const html = await new Response(prelude).text()
    if (failed) throw failed
    return html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, ' ').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  })
}

describe('the shop’s takings', () => {
  it('are on Overview for managers and owners, and an assistant’s starts at what needs attention', async () => {
    for (const role of ['owner', 'manager'] as const) {
      const words = await pageFor(role, OverviewPage)
      expect(words, role).toContain('Sales, including GST')
      expect(words, role).toContain('Last 7 days')
    }
    const words = await pageFor('assistant', OverviewPage)
    expect(words).toContain('Needs attention')
    expect(words).toContain('Orders to pack')
    expect(words).not.toMatch(/Sales|Average order value|Last 7 days/)
  })

  it('are in Customers for managers and owners alone', async () => {
    const guest = await place([{ id: (await variant('the-oxford-shirt', 'White', 'M')).id }], { method: 'cod' })
    const list = (params: Record<string, string>) => () => CustomersPage({ searchParams: Promise.resolve(params) })
    const customer = () => CustomerPage({ params: Promise.resolve({ id: guestRef(guest.mobile) }) })
    const spent = formatINR(guest.total)

    expect(await pageFor('manager', list({ q: guest.mobile }))).toContain('Spent')
    expect(await pageFor('manager', customer)).toContain(`Total spent ${spent}`)

    const seen = await pageFor('assistant', list({ q: guest.mobile }))
    expect(seen).toContain(guest.email)
    expect(seen).not.toMatch(/spent/i)
    expect(seen).not.toContain(spent)
    // Asking for it in the address says nothing either.
    expect(await pageFor('assistant', list({ q: guest.mobile, spent: '25000', sort: 'spent', dir: 'desc' }))).toContain(guest.email)
    expect(await pageFor('assistant', customer)).not.toMatch(/spent/i)
  })
})
