import { withLinkWords } from '@/content/text'
import { pagePath } from './links'

/** A name as the words of a link in running text, which cannot hold square brackets: they would end the link early. */
const asLinkWords = (name: string) => name.replaceAll('[', '(').replaceAll(']', ')')

/**
 * A document, page or story with every link that opens the page (`leads`, by the link's own path) and reads the old name reading the new one,
 * or null when it has none: a link field (`{ label, href }`: the menus, buttons, the announcement)
 * and a link in running text (`[Linen shirts](/men/linen-shirts)`), a filtered view of the page
 * included. The rest of the text stays as it was typed, links worded differently keep their words,
 * and a text that `stays` (./within-checks.ts), by its path, keeps the old name. Pure.
 */
export function withLinksRenamed<T>(value: T, path: string | ((linked: string) => boolean), from: string, to: string, stays: (path: string) => boolean = () => false): T | null {
  let changed = false
  const opens = typeof path === 'string' ? (linked: string) => linked === path : path
  const leads = (href: unknown) => typeof href === 'string' && opens(pagePath(href))
  const walk = (part: unknown, at: string): unknown => {
    const inside = (key: string | number) => (at ? `${at}.${key}` : String(key))
    if (typeof part === 'string') {
      const text = withLinkWords(part, (link) => (link.text === asLinkWords(from) && leads(link.href) ? asLinkWords(to) : null))
      if (text === part || stays(at)) return part
      changed = true
      return text
    }
    if (Array.isArray(part)) return part.map((item, index) => walk(item, inside(index)))
    if (!part || typeof part !== 'object') return part
    const next = Object.fromEntries(Object.entries(part).map(([key, item]) => [key, walk(item, inside(key))]))
    if (next.label === from && leads(next.href) && !stays(inside('label'))) {
      changed = true
      next.label = to
    }
    return next
  }
  const next = walk(value, '') as T
  return changed ? next : null
}
