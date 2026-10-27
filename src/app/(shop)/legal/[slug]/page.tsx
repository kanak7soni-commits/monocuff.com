import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getLegalPage, legalPages } from '@/content'
import { pageMetadata } from '@/lib/metadata'
import { ContentPage } from '@/ui/ContentPage'

/*
 * Terms of sale, privacy, cookies, accessibility and grievance redressal, from
 * src/content/legal.ts, each with its "Last updated" date. Prerendered; an unknown slug is a 404.
 */
export const instant = false

export function generateStaticParams() {
  return legalPages.map((page) => ({ slug: page.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = getLegalPage((await params).slug)
  if (!page) return {}
  return pageMetadata({ title: page.title, description: page.description, path: page.href })
}

export default async function LegalPage({ params }: { params: Promise<{ slug: string }> }) {
  const page = getLegalPage((await params).slug)
  if (!page) notFound()
  return <ContentPage page={page} />
}
