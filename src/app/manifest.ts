import type { MetadataRoute } from 'next'
import { webManifest } from '@/lib/metadata'
import { themeColourOf } from '@/lib/site/appearance'
import { storeWording } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { getDyeBook } from '@/server/site/dye-book'
import { store } from '@/theme/store'

/**
 * /manifest.webmanifest: the store's name and description from Settings, Store details, the icons
 * drawn from the mark (STITCHFORD.md §2.2) and the page ground from Settings, Appearance. Cached with
 * the settings, so it follows a change made in the office.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const settings = await getSettings()
  const book = getDyeBook()
  return webManifest({
    name: settings.store.name,
    description: storeWording(settings).description,
    colour: book ? themeColourOf(settings.appearance, book) : store.themeColor,
  })
}
