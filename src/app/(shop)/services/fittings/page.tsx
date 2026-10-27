import { getContentPage } from '@/content'
import { pageMetadata } from '@/lib/metadata'
import { ContentPage } from '@/ui/ContentPage'

const page = getContentPage('/services/fittings')!

export const metadata = pageMetadata({ title: page.title, description: page.description, path: page.href })

/** Fittings, alterations and repairs (src/content/about.ts). */
export default function FittingsPage() {
  return <ContentPage page={page} />
}
