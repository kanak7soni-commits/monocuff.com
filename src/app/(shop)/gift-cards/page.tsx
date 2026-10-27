import { getContentPage } from '@/content'
import { pageMetadata } from '@/lib/metadata'
import { ContentPage } from '@/ui/ContentPage'

const page = getContentPage('/gift-cards')!

export const metadata = pageMetadata({ title: page.title, description: page.description, path: page.href })

/** Gift cards (src/content/about.ts). */
export default function GiftCardsPage() {
  return <ContentPage page={page} />
}
