import { plainText } from '@/content/text'
import type { ContentPage as ContentPageData } from '@/content/types'
import { faqJsonLd } from '@/lib/structured-data'
import { listProducts, type ProductCardData } from '@/server/catalog'
import { getSettings } from '@/server/site'
import { JsonLd } from '@/ui/JsonLd'
import { ContentPage, sectionFor } from './index'

/**
 * A written page as the shop serves it (help, legal and house pages): the page from `getPage()`
 * (published, facts filled in, shown as the shop sells now), its section from the live footer, the
 * product cards its Product sections show, and FAQPage structured data for its questions. All of it
 * is cached (no request data), so the page stays in the static shell. The route reads the page,
 * answers 404 when there is none, and gives its metadata.
 *
 *   const page = await getPage('/help/returns')
 *   if (!page) notFound()
 *   return <ShopContentPage page={page} />
 */
export async function ShopContentPage({ page }: { page: ContentPageData }) {
  const slugs = [...new Set(page.blocks.flatMap((block) => (block.type === 'product' ? [block.slug] : [])))]
  const [settings, cards] = await Promise.all([getSettings(), slugs.length ? listProducts({ slugs }) : Promise.resolve([] as ProductCardData[])])
  const products = Object.fromEntries(cards.map((card) => [card.slug, card]))
  const questions = page.blocks.flatMap((block) => (block.type === 'faq' ? block.items : []))
  return (
    <ContentPage page={page} section={sectionFor(page.href, settings.menus.footer.columns)} products={products}>
      {questions.length ? <JsonLd data={faqJsonLd(questions.map((q) => ({ question: plainText(q.question), answer: plainText(q.answer) })))} /> : null}
    </ContentPage>
  )
}
