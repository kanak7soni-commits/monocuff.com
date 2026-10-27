import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getContentPage, housePages } from '@/content'
import { pageMetadata } from '@/lib/metadata'
import { ContentPage } from '@/ui/ContentPage'

/** The atelier and careers pages, under /about (src/content/about.ts). An unknown slug is a 404. */
export const instant = false

const PREFIX = '/about/'

export function generateStaticParams() {
  return housePages.filter((page) => page.href.startsWith(PREFIX)).map((page) => ({ slug: page.href.slice(PREFIX.length) }))
}

const pageFor = (slug: string) => getContentPage(`${PREFIX}${slug}`)

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = pageFor((await params).slug)
  if (!page) return {}
  return pageMetadata({ title: page.title, description: page.description, path: page.href })
}

export default async function AboutSubPage({ params }: { params: Promise<{ slug: string }> }) {
  const page = pageFor((await params).slug)
  if (!page) notFound()
  return <ContentPage page={page} />
}
