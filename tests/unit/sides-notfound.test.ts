import { isValidElement, Suspense, type ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { scopeForState, UNAVAILABLE_HEADER, type ShopScope } from '@/lib/sides'

/*
 * The 404 page as the closed-side page (spec/SIDES.md §10.4): src/proxy.ts answers an address of the
 * side that is off with the shop's 404 page and a request header naming the side; the page's title
 * and description then say the side is not sold at present. The header is honoured only while that
 * side is in fact off, and with both sides open the page reads no request at all. notFound() in a
 * shop page (src/app/(shop)/not-found.tsx) follows the same rule, so a product page of the closed
 * side drawn again after a Server Action posted from it is the closed-side page too (§18.4).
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

import { generateMetadata as shopGenerateMetadata } from '@/app/(shop)/not-found'
import { generateMetadata } from '@/app/not-found'
import { NotFoundBody } from '@/ui/NotFoundBody'
import { NotFoundForRequest } from '@/ui/NotFoundBody/request'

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

describe('notFound() in a shop page', () => {
  it('has the same title and description as the 404 page in every state', async () => {
    for (const [state_, header] of [['both', 'men'], ['women', 'men'], ['men', 'women'], ['women', null]] as const) {
      state.scope = scopeForState(state_)
      state.headers = new Headers(header ? { [UNAVAILABLE_HEADER]: header } : {})
      expect(await shopGenerateMetadata()).toEqual(await generateMetadata())
    }
    state.scope = scopeForState('women')
    state.headers = new Headers({ [UNAVAILABLE_HEADER]: 'men' })
    expect((await shopGenerateMetadata()).title).toBe('This page is not available')
  })
})

describe('the 404 body for the request', () => {
  /** What NotFoundForRequest draws: the body's props, or, behind Suspense, the placeholder and the props drawn for the request. */
  async function drawn() {
    const element = (await NotFoundForRequest()) as ReactElement<Record<string, unknown>>
    if (element.type === NotFoundBody) return { props: element.props }
    expect(element.type).toBe(Suspense)
    const fallback = element.props.fallback as ReactElement<Record<string, unknown>>
    const child = element.props.children as ReactElement<{ closed: string }>
    expect(isValidElement(child)).toBe(true)
    const inner = (await (child.type as (props: { closed: string }) => Promise<ReactElement<Record<string, unknown>>>)(child.props))
    expect(inner.type).toBe(NotFoundBody)
    return { fallback: fallback.props, props: inner.props }
  }

  it('is the ordinary body, with no request read, while both sides are open', async () => {
    state.headers.set(UNAVAILABLE_HEADER, 'men')
    expect(await drawn()).toEqual({ props: {} })
    expect(state.headersRead).toBe(0)
  })

  it('is the closed-side page for an address the proxy named, behind a placeholder of the same height', async () => {
    state.scope = scopeForState('women')
    state.headers.set(UNAVAILABLE_HEADER, 'men')
    expect(await drawn()).toEqual({ fallback: { placeholder: true }, props: { closed: 'men' } })
  })

  it('is the ordinary body for any other address while a side is off', async () => {
    state.scope = scopeForState('men')
    expect((await drawn()).props).toEqual({ closed: null })
    state.headers.set(UNAVAILABLE_HEADER, 'men')
    expect((await drawn()).props).toEqual({ closed: null })
  })
})
