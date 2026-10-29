import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { siteMetadata, TITLE_TEMPLATE } from '@/lib/metadata'
import { store } from '@/theme/store'
import { houseFont, shopFont } from '@/theme/fonts'
import './globals.css'

export const metadata: Metadata = {
  ...siteMetadata(store.description),
  title: { default: `${store.name}: coats, knitwear and tailoring`, template: TITLE_TEMPLATE },
}

export const viewport: Viewport = {
  themeColor: store.themeColor,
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
