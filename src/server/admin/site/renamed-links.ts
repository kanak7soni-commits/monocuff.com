import 'server-only'

import { withLinksRenamed } from '@/lib/site/renamed-links'
import { db } from '../../db/client'
import { readAddressesThrough } from '../../open-addresses'
import { wordsOfDatedPages } from '../../site'
import { expireAddresses } from './addresses'
import type { Actor } from './engine'
import { dateChangedPages } from './page-dates'
import { rewriteContent } from './rewrite'
import { placesOf, placesSentence } from './usage'

/**
 * After a category or a collection is renamed: every link on the site that read its old name reads
 * the new one (the menus and footer, the home page, the announcement, collection introductions,
 * pages and stories), on the shop and in waiting drafts alike; each is a version of its own that
 * can be restored. A link at an old address of the page is one of them. Answers what to add to the message of the save, naming the places, and those where
 * a text has no room for the new name; or "".
 */
export async function renameLinks(actor: Actor, path: string, from: string, to: string): Promise<string> {
  const [words, through] = await Promise.all([wordsOfDatedPages(), readAddressesThrough()])
  const opens = (linked: string) => through(linked).includes(path)
  const { changed, stayed } = await db.transaction((tx) =>
    rewriteContent(tx, actor, (value, stays) => withLinksRenamed(value, opens, from, to, stays) ?? value, { action: 'links_renamed', note: `Links named “${from}” renamed “${to}”`, detail: { path, from, to } }),
  )
  if (changed.length) {
    expireAddresses()
    await dateChangedPages(words)
  }
  const [renamed, left] = await Promise.all([placesOf(changed), placesOf(stayed)])
  return [
    renamed.length ? ` Links named “${from}” were also renamed in ${placesSentence(renamed)}.` : '',
    left.length ? ` In ${placesSentence(left)}, the old name remains where the new one would make a text too long. Please change it there.` : '',
  ].join('')
}
