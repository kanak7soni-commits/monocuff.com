import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { siteMetadata } from '@/lib/metadata'
import { brandOf, derivedSettings, storeWording } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { store } from '@/theme/store'
import { houseFont, shopFont } from '@/theme/fonts'
import { BrandProvider } from '@/ui/Brand'
import './globals.css'

/**
 * The site's defaults from the store's live settings (Settings, Store details): the description,
 * the title of a page without its own ("Tenter: coats, knitwear and tailoring", in the wording for
 * the sides open now) and the title template ("Delivery | Tenter").
 */
export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  const { description, title } = storeWording(settings)
  return siteMetadata({ name: settings.store.name, description, title })
}

export const viewport: Viewport = {
  themeColor: store.themeColor,
  width: 'device-width',
  initialScale: 1,
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const settings = await getSettings()
  const { phoneHref, whatsappHref } = derivedSettings(settings)
  return (
    <html lang="en-IN" className={`${houseFont.variable} ${shopFont.variable}`}>
      <body>
        <BrandProvider brand={brandOf(settings)} contact={{ phone: settings.contact.clientServices.phone, phoneHref, whatsappHref }}>
          {children}
        </BrandProvider>
      </body>
    </html>
  )
}
