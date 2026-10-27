import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getHelpPage, helpPages, plainText } from '@/content'
import { pageMetadata } from '@/lib/metadata'
import { faqJsonLd } from '@/lib/structured-data'
import { ContentPage } from '@/ui/ContentPage'
import { JsonLd } from '@/ui/JsonLd'

/*
 * Help pages from src/content/help.ts: delivery, returns, size guide, contact and FAQs. Each is
 * prerendered; an unknown slug is answered with the 404 page before anything streams, so this
 * segment may block a navigation (instant validation off), as the side home does.
 */
export const instant = false

export function generateStaticParams() {
  return helpPages.map((page) => ({ slug: page.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = getHelpPage((await params).slug)
  if (!page) return {}
  return pageMetadata({ title: page.title, description: page.description, path: page.href })
}

export default async function HelpPage({ params }: { params: Promise<{ slug: string }> }) {
  const page = getHelpPage((await params).slug)
  if (!page) notFound()
  const questions = page.blocks.flatMap((block) => (block.type === 'faq' ? block.items : []))
  return (
    <ContentPage page={page}>
      {questions.length ? (
        <JsonLd data={faqJsonLd(questions.map((q) => ({ question: plainText(q.question), answer: plainText(q.answer) })))} />
      ) : null}
    </ContentPage>
  )
}
