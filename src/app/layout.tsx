import type { Metadata, Viewport } from 'next'
import type { CSSProperties, ReactNode } from 'react'
import { siteMetadata } from '@/lib/metadata'
import { appearanceStyle, paperStyle, themeColourOf } from '@/lib/site/appearance'
import { brandOf, derivedSettings, storeWording } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { getDyeBook } from '@/server/site/dye-book'
import { store } from '@/theme/store'
import { houseFont, shopFont } from '@/theme/fonts'
import { BrandProvider } from '@/ui/Brand'
import { LostFiles } from '@/ui/LostFiles'
import { KEEP_EARLY_PRESS } from '@/ui/ShopForm/early-press'
import './globals.css'
// After globals.css on purpose: the faces the office may choose instead of Albert Sans, and the
// italics, add their stylesheets at the end, so every other stylesheet keeps its place in the order.
import { otherHouseFaceClasses } from '@/theme/house-faces'
import { italicFaceClasses } from '@/theme/italics'

/**
 * The site's defaults from the store's live settings (Settings, Store details): the description,
 * the title of a page without its own ("Stitchford: men’s shirts", in the wording for
 * the sides open now) and the title template ("Delivery | Stitchford"), its
 * icon and its picture for shared links.
 */
export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  const { description, title } = storeWording(settings)
  return siteMetadata({ store: settings.store, description, title })
}

/** The browser bar's colour on phones follows the page background (Settings, Appearance). */
export async function generateViewport(): Promise<Viewport> {
  const { appearance } = await getSettings()
  const book = getDyeBook()
  return { themeColor: book ? themeColourOf(appearance, book) : store.themeColor, width: 'device-width', initialScale: 1 }
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const settings = await getSettings()
  const { phoneHref } = derivedSettings(settings)
  // The colours, house face and wordmark spacing changed in Settings, Appearance; nothing for the starting appearance.
  const book = getDyeBook()
  const appearance = book ? appearanceStyle(settings.appearance, book) : {}
  const paper = book && paperStyle(settings.appearance, book)
  return (
    <html lang="en-IN" className={`${houseFont.variable} ${shopFont.variable} ${otherHouseFaceClasses} ${italicFaceClasses}`} style={Object.keys(appearance).length ? (appearance as CSSProperties) : undefined}>
      <body>
        <script dangerouslySetInnerHTML={{ __html: KEEP_EARLY_PRESS }} />
        <LostFiles />
        {paper ? <style dangerouslySetInnerHTML={{ __html: paper }} /> : null}
        <BrandProvider brand={brandOf(settings)} contact={{ phone: settings.contact.clientServices.phone, phoneHref }} words={settings.words}>
          {children}
        </BrandProvider>
      </body>
    </html>
  )
}
