import { getContentPage } from '@/content'
import { pageMetadata } from '@/lib/metadata'
import { ContentPage } from '@/ui/ContentPage'

const page = getContentPage('/about')!

export const metadata = pageMetadata({ title: page.title, description: page.description, path: page.href })

/** About Tenter (src/content/about.ts). */
export default function AboutPage() {
  return <ContentPage page={page} />
}
