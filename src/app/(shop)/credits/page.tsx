import { getContentPage } from '@/content'
import { pageMetadata } from '@/lib/metadata'
import { ContentPage } from '@/ui/ContentPage'

const page = getContentPage('/credits')!

export const metadata = pageMetadata({ title: page.title, description: page.description, path: page.href })

/** Credits for photographs, data and typefaces (src/content/about.ts). */
export default function CreditsPage() {
  return <ContentPage page={page} />
}
