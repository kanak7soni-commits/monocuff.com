import { beforeEach, describe, expect, it, vi } from 'vitest'
import { scopeForState, SHOP_STATES, type ShopScope } from '@/lib/sides'

/*
 * The 404 page is static in every state (STITCHFORD.md §3): the shop sells men only, so src/proxy.ts
 * answers /women and its addresses like any unknown address, and neither not-found page reads the
 * request. There is no closed-side page any more; these tests guard that its words and its
 * request header do not come back. notFound() in a shop page (src/app/(shop)/not-found.tsx) has
 * the same title, description and body as an address no route matches (src/app/not-found.tsx).
 */

const state = vi.hoisted(() => ({ scope: null as unknown as ShopScope, headersRead: 0, scopeRead: 0 }))
vi.mock('@/server/site/sides', () => ({
  getShopScope: vi.fn(async () => {
    state.scopeRead++
    return state.scope
  }),
}))
vi.mock('@/server/site', async () => {
  const { startingSettings } = await import('@/lib/site/starting-settings')
  return { getSettings: vi.fn(async () => startingSettings) }
})
vi.mock('next/headers', () => ({
  headers: vi.fn(async () => {
    state.headersRead++
    return new Headers({ 'x-shop-closed-side': 'women' })
  }),
}))

// The page's body reads the catalogue; only its words are tested here.
vi.mock('@/ui/NotFoundBody', () => ({ NotFoundBody: () => null }))
vi.mock('@/ui/ShopFrame', () => ({ ShopFrame: () => null }))

import { generateMetadata as shopGenerateMetadata } from '@/app/(shop)/not-found'
import { generateMetadata } from '@/app/not-found'
import { NotFoundBody } from '@/ui/NotFoundBody'
import { NotFoundForRequest } from '@/ui/NotFoundBody/request'

const ORDINARY = { title: 'Page not found', description: 'The page you are looking for may have moved or is no longer available.' }

beforeEach(() => {
  state.scope = scopeForState('men')
  state.headersRead = 0
  state.scopeRead = 0
})

describe('the 404 page’s title and description', () => {
  it('is the ordinary 404 in every state, without reading the request or the sides', async () => {
    for (const shopState of SHOP_STATES) {
      state.scope = scopeForState(shopState)
      expect(await generateMetadata()).toEqual(ORDINARY)
    }
    expect(state.headersRead).toBe(0)
    expect(state.scopeRead).toBe(0)
  })

  it('never names a side, or says the clothing is not sold at present', async () => {
    const words = JSON.stringify(await generateMetadata())
    expect(words).not.toMatch(/women|men’s|not available|at present/i)
  })
})

describe('notFound() in a shop page', () => {
  it('has the same title and description as the 404 page in every state', async () => {
    for (const shopState of SHOP_STATES) {
      state.scope = scopeForState(shopState)
      expect(await shopGenerateMetadata()).toEqual(await generateMetadata())
    }
    expect(state.headersRead).toBe(0)
  })
})

describe('the 404 body for the request', () => {
  it('is the ordinary body with no props, and reads no request, in every state', async () => {
    for (const shopState of SHOP_STATES) {
      state.scope = scopeForState(shopState)
      const element = NotFoundForRequest()
      expect(element.type).toBe(NotFoundBody)
      expect(element.props).toEqual({})
    }
    expect(state.headersRead).toBe(0)
    expect(state.scopeRead).toBe(0)
  })
})
