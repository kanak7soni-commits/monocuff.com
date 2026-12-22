import type { InlineRun } from '@/content/text'
import { parseInline } from '@/content/text'
import { pagePath } from './links'

/**
 * A document, page or story with every link to `path` that reads the old name reading the new one,
 * or null when it has none: a link field (`{ label, href }`: the menus, buttons, the announcement)
 * and a link in running text (`[Linen shirts](/men/linen-shirts)`), a filtered view of the page
 * included. Links worded differently keep their words. Pure.
 */
export function withLinksRenamed<T>(value: T, path: string, from: string, to: string): T | null {
  let changed = false
  const leads = (href: unknown) => typeof href === 'string' && pagePath(href) === path
  const written = (run: InlineRun) => {
    if (run.kind === 'text') return run.text
    if (run.text !== from || !leads(run.href)) return `[${run.text}](${run.href})`
    changed = true
    return `[${to}](${run.href})`
  }
  const walk = (part: unknown): unknown => {
    if (typeof part === 'string') return part.includes(`[${from}](`) ? parseInline(part).map(written).join('') : part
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
