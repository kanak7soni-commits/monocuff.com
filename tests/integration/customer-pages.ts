/** An order's pages as its customer reads them. A test that draws one mocks `connection` (next/server), which waits for a request. */
import { createElement, type ReactNode } from 'react'
import { prerender } from 'react-dom/static'
import { asBrowser, type Browser } from './setup'

type OrderPage = (props: { params: Promise<{ number: string }> }) => ReactNode | Promise<ReactNode>

/** The words of one of them, in order. */
export async function readPage({ number, browser }: { number: string; browser: Browser }, Page: OrderPage): Promise<string> {
  return asBrowser(browser, async () => {
    let failed: unknown
    const { prelude } = await prerender(createElement(Page, { params: Promise.resolve({ number }) }), { onError: (error) => void (failed ??= error) })
    const html = await new Response(prelude).text()
    if (failed) throw failed
    return html
      .replace(/<(script|style)[^>]*>.*?<\/\1>/gs, '')
      .replace(/<!--.*?-->/gs, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#x27;/g, '’')
      .replace(/\s+/g, ' ')
  })
}
