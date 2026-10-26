import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { store } from '@/theme/store'
import { houseFont, shopFont } from './fonts'
import './globals.css'

const siteUrl = process.env.SITE_URL ?? 'http://localhost:3000'

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: `${store.name}: coats, knitwear and tailoring`, template: `%s | ${store.name}` },
  description:
    'Coats, knitwear and tailoring made in Portugal and finished by hand. Complimentary delivery and returns across India, with fittings at our Mumbai atelier.',
  openGraph: { siteName: store.name, locale: 'en_IN', type: 'website' },
  formatDetection: { telephone: false },
}

export const viewport: Viewport = {
  themeColor: '#f0f1f3',
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" className={`${houseFont.variable} ${shopFont.variable}`}>
      <body>{children}</body>
    </html>
  )
}
