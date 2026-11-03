import { beforeEach, describe, expect, it, vi } from 'vitest'
import { scopeForState, UNAVAILABLE_HEADER, type ShopScope } from '@/lib/sides'

/*
 * The 404 page as the closed-side page (spec/SIDES.md §10.4): src/proxy.ts answers an address of the
 * side that is off with the shop's 404 page and a request header naming the side; the page's title
 * and description then say the side is not sold at present. The header is honoured only while that
 * side is in fact off, and with both sides open the page reads no request at all.
 */

const state = vi.hoisted(() => ({ scope: null as unknown as ShopScope, headers: new Headers(), headersRead: 0 }))
vi.mock('@/server/site/sides', () => ({ getShopScope: vi.fn(async () => state.scope) }))
vi.mock('next/headers', () => ({
  headers: vi.fn(async () => {
    state.headersRead++
    return state.headers
  }),
}))

// The page's body reads the catalogue; only its words are tested here.
vi.mock('@/ui/NotFoundBody', () => ({ NotFoundBody: () => null }))
vi.mock('@/ui/ShopFrame', () => ({ ShopFrame: () => null }))

import { generateMetadata } from '@/app/not-found'

beforeEach(() => {
  state.scope = scopeForState('both')
  state.headers = new Headers()
  state.headersRead = 0
})

describe('the 404 page’s title and description', () => {
  it('is the ordinary 404 with both sides open, without reading the request', async () => {
    state.headers.set(UNAVAILABLE_HEADER, 'men')
    expect(await generateMetadata()).toEqual({ title: 'Page not found', description: 'The link may be out of date, or the page may have moved.' })
    expect(state.headersRead).toBe(0)
  })

  it('names the closed side for an address of it', async () => {
    state.scope = scopeForState('women')
    state.headers.set(UNAVAILABLE_HEADER, 'men')
    expect(await generateMetadata()).toEqual({ title: 'This page is not available', description: 'We are not selling men’s clothing at present.' })
    state.scope = scopeForState('men')
    state.headers.set(UNAVAILABLE_HEADER, 'women')
    expect(await generateMetadata()).toEqual({ title: 'This page is not available', description: 'We are not selling women’s clothing at present.' })
  })

  it('stays the ordinary 404 for an unknown address, or a header naming a side that is open', async () => {
    state.scope = scopeForState('women')
    expect((await generateMetadata()).title).toBe('Page not found')
    state.headers.set(UNAVAILABLE_HEADER, 'women')
    expect((await generateMetadata()).title).toBe('Page not found')
  })
})
