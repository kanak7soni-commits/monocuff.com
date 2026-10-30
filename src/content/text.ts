/**
 * Helpers for reading the content model: split text into link runs for rendering, list every
 * customer-visible string of a block (for tests and search), and count words for reading time.
 */

import type { Block, ContentPage, Figure, JournalStory } from './types'

export type InlineRun = { kind: 'text'; text: string } | { kind: 'link'; text: string; href: string }

const LINK = /\[([^\]]+)\]\(([^()\s]+)\)/g

/** "Read our [returns policy](/help/returns)." → text, link, text runs. */
export function parseInline(text: string): InlineRun[] {
  const runs: InlineRun[] = []
  let last = 0
  for (const match of text.matchAll(LINK)) {
    const index = match.index ?? 0
    if (index > last) runs.push({ kind: 'text', text: text.slice(last, index) })
    runs.push({ kind: 'link', text: match[1]!, href: match[2]! })
    last = index + match[0].length
  }
  if (last < text.length) runs.push({ kind: 'text', text: text.slice(last) })
  return runs
}

/** The text as a reader sees it, with link syntax removed. */
export function plainText(text: string): string {
  return text.replace(LINK, '$1')
}

/** Every link in a string. */
export function linksIn(text: string): { text: string; href: string }[] {
  return parseInline(text).flatMap((r) => (r.kind === 'link' ? [{ text: r.text, href: r.href }] : []))
}

/** Site paths start with a single slash; everything else (https:, tel:, mailto:) is external. */
export function isSitePath(href: string): boolean {
  return href.startsWith('/') && !href.startsWith('//')
}

function figureStrings(f: Figure): string[] {
  return [f.alt, f.title, f.caption].filter((s): s is string => !!s)
}

/** Every string in a block that a customer can read or hear, still carrying link syntax. */
export function blockStrings(block: Block): string[] {
  switch (block.type) {
    case 'p':
    case 'h2':
    case 'h3':
    case 'note':
      return [block.text]
    case 'list':
      return block.items
    case 'table':
      return [block.caption, ...block.head, ...block.rows.flat()]
    case 'dl':
      return block.items.flatMap((i) => [i.term, i.text])
    case 'faq':
      return block.items.flatMap((i) => [i.question, i.answer])
    case 'image':
      return figureStrings(block)
    case 'gallery':
      return block.images.flatMap(figureStrings)
    case 'quote':
      return [block.text, block.cite].filter((s): s is string => !!s)
    case 'product':
    case 'sizeChart':
      return []
  }
}

/** Every customer-visible string on a page, including its title, description and actions. */
export function pageStrings(page: ContentPage): string[] {
  return [
    page.title,
    page.description,
    ...(page.intro ? [page.intro] : []),
    ...(page.actions ?? []).map((a) => a.label),
    ...page.blocks.flatMap(blockStrings),
  ]
}

export function storyStrings(story: JournalStory): string[] {
  return [
    story.title,
    story.description,
    story.standfirst,
    ...figureStrings(story.hero),
    ...(story.teaser ? figureStrings(story.teaser) : []),
    ...story.blocks.flatMap(blockStrings),
  ]
}

/** Words in the running text (paragraphs, headings, lists and quotes; not captions or alt text). */
export function wordCount(blocks: Block[]): number {
  return blocks
    .flatMap((b) => {
      switch (b.type) {
        case 'p':
        case 'h2':
        case 'h3':
        case 'quote':
          return [b.text]
        case 'list':
          return b.items
        case 'faq':
          return b.items.flatMap((i) => [i.question, i.answer])
        default:
          return []
      }
    })
    .map((t) => plainText(t).split(/\s+/).filter(Boolean).length)
    .reduce((a, b) => a + b, 0)
}

/** Photographs in the running text (single images and each image of a gallery). */
export function photographCount(blocks: Block[]): number {
  return blocks.reduce((n, b) => n + (b.type === 'image' ? 1 : b.type === 'gallery' ? b.images.length : 0), 0)
}

/** Words a minute for a considered read of illustrated long-form text. */
export const WORDS_PER_MINUTE = 180

/**
 * Minutes to read a story: its words at 180 a minute, plus time to look at each photograph
 * (12 seconds for the first, a second less for each one after, never under 3 seconds, as
 * long-form publishers count it). The hero counts as the first photograph. Never less than 2.
 */
export function readingMinutes(blocks: Block[], { hero = true }: { hero?: boolean } = {}): number {
  const photographs = photographCount(blocks) + (hero ? 1 : 0)
  let seconds = (wordCount(blocks) / WORDS_PER_MINUTE) * 60
  for (let i = 0; i < photographs; i++) seconds += Math.max(3, 12 - i)
  return Math.max(2, Math.round(seconds / 60))
}

/** "6-minute read" */
export function readTimeLabel(minutes: number): string {
  return `${minutes}-minute read`
}
