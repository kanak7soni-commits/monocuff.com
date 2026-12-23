import 'server-only'

import { withLinksRenamed } from '@/lib/site/renamed-links'
import { db } from '../../db/client'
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
 * can be restored. Answers what to add to the message of the save, naming the places, or "".
 */
export async function renameLinks(actor: Actor, path: string, from: string, to: string): Promise<string> {
  const words = await wordsOfDatedPages()
  const changed = await db.transaction((tx) =>
    rewriteContent(tx, actor, (value) => withLinksRenamed(value, path, from, to) ?? value, { action: 'links_renamed', note: `Links named “${from}” renamed “${to}”`, detail: { path, from, to } }),
  )
  if (!changed.length) return ''
  expireAddresses()
  await dateChangedPages(words)
  const places = await placesOf(changed)
  return places.length ? ` Links named “${from}” were also renamed in ${placesSentence(places)}.` : ''
}
