import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { withAddressesMoved } from '@/lib/site/addresses'
import { pageDocumentSchema } from '@/lib/site/content'
import { withLinksRenamed } from '@/lib/site/renamed-links'
import { changedWithinChecks, keepsPassing } from '@/lib/site/within-checks'

/* Changes the shop makes by itself to saved words: no text is taken past its checks, and every other one changes. */

const link = '[Linen shirts](/men/linen-shirts)'
/** A text of so many characters that ends with the link. */
const upTo = (length: number) => `${'Light. '.repeat(100).slice(0, length - link.length - 1)} ${link}`
const page = (...blocks: { type: string; text: string }[]) => ({ title: 'Diwali', description: 'Shirts for the festive season, in cotton and linen, delivered across India.', blocks })

const moved = (value: unknown, stays: (path: string) => boolean) => withAddressesMoved(value, [{ from: '/men/linen-shirts', to: '/men/linen-shirts-for-men' }], stays)
const renamed = (value: unknown, stays: (path: string) => boolean) => withLinksRenamed(value, '/men/linen-shirts', 'Linen shirts', 'Linen and cotton shirts', stays) ?? value

describe('a change across the site', () => {
  it('changes every text while each of them still passes its checks', () => {
    const before = page({ type: 'note', text: upTo(390) }, { type: 'p', text: link })
    expect(changedWithinChecks(pageDocumentSchema, before, moved)).toEqual({ value: moved(before, () => false), stayed: false })
    expect(changedWithinChecks(pageDocumentSchema, before, renamed).stayed).toBe(true)
  })

  it('leaves only the text that would grow past its limit', () => {
    const before = page({ type: 'note', text: upTo(398) }, { type: 'p', text: link }, { type: 'note', text: upTo(400) })
    for (const [change, now] of [[moved, '[Linen shirts](/men/linen-shirts-for-men)'], [renamed, '[Linen and cotton shirts](/men/linen-shirts)']] as const) {
      const { value, stayed } = changedWithinChecks(pageDocumentSchema, before, change)
      expect(stayed).toBe(true)
      expect(value).toEqual(page({ type: 'note', text: upTo(398) }, { type: 'p', text: now }, { type: 'note', text: upTo(400) }))
      expect(pageDocumentSchema.safeParse(value).success).toBe(true)
    }
  })

  it('changes an unfinished draft too, but for what the change itself would break', () => {
    const before = { ...page({ type: 'p', text: link }, { type: 'note', text: upTo(399) }, { type: 'p', text: '' }), title: '' }
    expect(pageDocumentSchema.safeParse(before).success).toBe(false)
    expect(changedWithinChecks(pageDocumentSchema, before, moved)).toEqual({
      value: { ...page({ type: 'p', text: '[Linen shirts](/men/linen-shirts-for-men)' }, { type: 'note', text: upTo(399) }, { type: 'p', text: '' }), title: '' },
      stayed: true,
    })
  })

  it('answers with the very value when there is nothing to change', () => {
    const before = page({ type: 'p', text: 'No links here.' })
    expect(changedWithinChecks(pageDocumentSchema, before, moved).value).toBe(before)
    expect(changedWithinChecks(pageDocumentSchema, null, renamed)).toEqual({ value: null, stayed: false })
  })

  it('leaves every text when only together they break a check', () => {
    const together = z.object({ a: z.string(), b: z.string() }).refine((value) => value.a.length + value.b.length <= 80, 'Keep both to 80 characters.')
    const before = { a: link, b: link }
    expect(changedWithinChecks(together, before, moved)).toEqual({ value: before, stayed: true })
  })
})

describe('words changed for the office', () => {
  it('keep passing their checks, and unfinished ones may change as they are', () => {
    const list = z.array(z.string().min(1)).max(2)
    expect(keepsPassing(list, ['a'], ['a', 'b'])).toBe(true)
    expect(keepsPassing(list, ['a', 'b'], ['a', 'b', 'c'])).toBe(false)
    expect(keepsPassing(list, ['a', '', 'c'], ['', 'c'])).toBe(true)
  })
})
