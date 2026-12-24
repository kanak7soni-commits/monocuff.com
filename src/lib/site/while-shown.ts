/**
 * What is hidden is checked once it is shown again (STITCHFORD.md §13.1): a section, a link or an
 * announcement that the shop does not show may be unfinished, in a draft and in what is published, so it
 * never stops the rest from being saved. The checks before saving (./checks.ts, ./copy-fields.ts) and the
 * schemas (./content.ts, ./settings.ts) learn here what a document hides. Pure
 * (tests/unit/while-shown.test.ts).
 */

import { z } from 'zod'
import { onlyUnfinished, unsafeAddresses } from './drafts'
import { getIn, setIn } from './edit'
import type { HomeDocument } from './content'
import type { BuiltInSection } from './home'

type Part = Record<string, unknown>
const isPart = (value: unknown): value is Part => typeof value === 'object' && value !== null && !Array.isArray(value)

/** What the home page holds of each of the shop's own sections, beside its place in the list, by path: its words, its picks and its headings. */
export const SECTION_PARTS: Record<BuiltInSection, readonly string[]> = {
  categories: ['categoryFeature', 'categoryList', 'words.categories'],
  fabric: ['fabric', 'words.fabric', 'words.fabricLink', 'words.fabricsLink'],
  making: ['making'],
  services: ['services', 'words.assistance'],
  journal: ['journal', 'journalCount', 'words.journal', 'words.journalLink'],
}

/** What the home page holds elsewhere of the parts it hides, by path: those of a section of the shop's own, the headings of New in and of size assistance, and the link to Shop the look while fewer than two products are chosen for it. */
export function hiddenHomeParts(home: unknown): string[] {
  const { sections, newIn, services, look } = (home ?? {}) as Partial<HomeDocument>
  const off = Array.isArray(sections) ? sections.filter((section) => section?.shown === false) : []
  const own = off.flatMap((section) => SECTION_PARTS[section.type as BuiltInSection] ?? [])
  return [...new Set([...own, ...(newIn?.shown === false ? ['words.newIn', 'words.newInLink'] : []), ...(services?.assistance?.shown === false ? ['words.assistance'] : []), ...(Array.isArray(look) && look.length < 2 ? ['words.look'] : [])])]
}

/** Whether a part says itself that the shop does not show it: a section or a page (`shown`), a link of the menus (`show`), or an announcement or the newsletter (`on`, beside its `text`). */
const saysHidden = (value: unknown): boolean => isPart(value) && (value.shown === false || value.show === 'hidden' || (value.on === false && 'text' in value))

/** What a document hides, by path: what stands beside a switch that is off, though not a part with a switch of its own, and the panel of a link that computers do not show. */
function hiddenParts(document: unknown): string[] {
  const hidden = hiddenHomeParts(document)
  const walk = (value: unknown, at: string) => {
    if (!value || typeof value !== 'object') return
    for (const [key, part] of Object.entries(value)) {
      const path = at ? `${at}.${key}` : key
      const switched = isPart(part) && ('shown' in part || 'on' in part)
      if ((saysHidden(value) && !switched) || (key === 'panel' && isPart(value) && value.show === 'phones')) hidden.push(path)
      else walk(part, path)
    }
  }
  walk(document, '')
  return hidden
}

/** Whether a path of a document is within what it hides. */
export function hiddenIn(document: unknown): (path: string) => boolean {
  const parts = hiddenParts(document)
  return (path) => parts.some((part) => path === part || path.startsWith(`${part}.`))
}

/** A part hidden by something elsewhere in its document, on its way to its own schema. */
class HiddenPart {
  constructor(readonly value: unknown) {}
}

/** A value with the parts at these paths marked as hidden, for `whileShown`: the step before a schema whose parts do not say it themselves. */
export function withHidden(value: unknown, paths: readonly string[]): unknown {
  return paths.reduce((marked, path) => {
    const part = getIn(marked, path)
    return part === undefined ? marked : setIn(marked, path, new HiddenPart(part))
  }, value)
}

/**
 * The schema of a part that can be hidden: checked in full while it is shown. Hidden, by its own word or
 * marked so (`withHidden`), it may be unfinished and is kept as it was written, unless it holds what
 * its editor could not have written, or an address of a kind the shop never links to.
 */
export function whileShown<Schema extends z.ZodType>(schema: Schema) {
  // Optional here, so that a part left out is the schema's to refuse or to fill in.
  const given = z.unknown().optional()
  return given.transform((part, ctx): z.output<Schema> => {
    const marked = part instanceof HiddenPart
    const value = marked ? part.value : part
    // Run in place, not parsed apart: a problem that leaves the rest to be checked (a text too long) still does.
    const read = schema._zod.run({ value, issues: [] }, { async: false }) as z.core.ParsePayload<z.output<Schema>>
    if (read.issues.length && (marked || saysHidden(value)) && onlyUnfinished(read.issues, value) && !Object.keys(unsafeAddresses(value)).length) return value as z.output<Schema>
    ctx.issues.push(...read.issues)
    return read.value
  })
}
