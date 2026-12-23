import { withLinkWords } from '@/content/text'
import { pagePath } from './links'

/** A name as the words of a link in running text, which cannot hold square brackets: they would end the link early. */
const asLinkWords = (name: string) => name.replaceAll('[', '(').replaceAll(']', ')')

/**
 * A document, page or story with every link to `path` that reads the old name reading the new one,
 * or null when it has none: a link field (`{ label, href }`: the menus, buttons, the announcement)
 * and a link in running text (`[Linen shirts](/men/linen-shirts)`), a filtered view of the page
 * included. The rest of the text stays as it was typed, and links worded differently keep their
 * words. Pure.
 */
export function withLinksRenamed<T>(value: T, path: string, from: string, to: string): T | null {
  let changed = false
  const leads = (href: unknown) => typeof href === 'string' && pagePath(href) === path
  const walk = (part: unknown): unknown => {
    if (typeof part === 'string') {
      const text = withLinkWords(part, (link) => (link.text === asLinkWords(from) && leads(link.href) ? asLinkWords(to) : null))
      if (text !== part) changed = true
      return text
    }
    if (Array.isArray(part)) return part.map(walk)
    if (!part || typeof part !== 'object') return part
    const next = Object.fromEntries(Object.entries(part).map(([key, item]) => [key, walk(item)]))
    if (next.label === from && leads(next.href)) {
      changed = true
      next.label = to
    }
    return next
  }
  const next = walk(value) as T
  return changed ? next : null
}
