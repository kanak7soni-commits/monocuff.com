import type { Metadata } from 'next'
import { closedSidePage } from '@/lib/sides'
import { NotFoundBody } from '@/ui/NotFoundBody'

const words = closedSidePage('women')

// Next.js adds <meta name="robots" content="noindex"> to 404 responses.
export const metadata: Metadata = { title: words.title, description: words.description }

/** "This page is not available. We are not selling women’s clothing at present." in the NotFound board's layout. */
export default function ClosedSide() {
  return <NotFoundBody closed="women" />
}
