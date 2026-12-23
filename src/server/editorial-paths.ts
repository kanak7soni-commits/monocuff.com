import 'server-only'

import type { Side } from '@/content/types'
import { fabricsSectionShown, readFabricPlaces } from './fabric-places'
import { journalShown, readPublishedPages, readPublishedStories } from './site/stored'

/** An address of the journal, the fabrics or the written pages, with the side it belongs to (null: the whole shop). */
export interface EditorialPath {
  path: string
  side: Side | null
}

/**
 * Every address of the journal, the fabrics and the written pages, each with its side: /journal
 * and each story on the shop (a story for Women or Men only carries its side; one for both, null;
 * none of them while the journal is off),
 * /fabrics and each fabric, and every help, legal and house page on the shop (/help/delivery,
 * /about, /credits…), from the database (src/server/site/stored.ts; the
 * starting content until it has been loaded). The side lets the proxy tell an address of a side
 * that is closed from an unknown one (spec/SIDES.md §2.5, §18.2). A fabric carries the side of all
 * its active products when they are all on one side (Oxford cotton: men), and null otherwise (both sides,
 * a unisex piece, or nothing on sale: Irish linen), so it leaves with that side (SIDES.md §9). One
 * used only by products of hidden categories, or hidden by the owner, is left out altogether, so its
 * address answers 404 until it is shown (STITCHFORD.md §4.6); with the Fabrics section hidden, all are. Read without 'use cache', because src/proxy.ts calls it before
 * any page renders.
 */
export async function readEditorialPathsWithSides(): Promise<EditorialPath[]> {
  const [section, places, pages, stories, journal] = await Promise.all([fabricsSectionShown(), readFabricPlaces(), readPublishedPages(), readPublishedStories(), journalShown()])
  return [
    ...(journal ? [{ path: '/journal', side: null }] : []),
    ...stories.map((story): EditorialPath => ({ path: `/journal/${story.slug}`, side: story.document.side === 'both' ? null : story.document.side })),
    ...(section ? [{ path: '/fabrics', side: null }] : []),
    ...places.filter((fabric) => !fabric.offShop).map((fabric): EditorialPath => ({ path: `/fabrics/${fabric.slug}`, side: fabric.side })),
    ...pages.map((page): EditorialPath => ({ path: page.href, side: null })),
  ]
}

/**
 * Every address of the journal, the fabrics and the written pages (readEditorialPathsWithSides
 * without the sides). src/proxy.ts reads it to answer any other address in those sections with a
 * real 404: those routes are prerendered, so by the time a page could call notFound() its shared
 * shell has already gone out with a 200. The office tells the proxy to read it again after a page,
 * story or fabric is published, unpublished, added or removed (`notePathsChanged('editorial')`,
 * src/lib/catalogue-changes.ts), so a page published in Site, Pages answers 200 at once and one
 * taken off answers 404 at once.
 */
export async function readEditorialPaths(): Promise<string[]> {
  return (await readEditorialPathsWithSides()).map((entry) => entry.path)
}
