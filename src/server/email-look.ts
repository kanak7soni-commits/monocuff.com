import 'server-only'

import type { EmailLook } from '@/lib/email-html'
import { absoluteUrl, siteUrl } from '@/lib/metadata'
import { paletteOf } from '@/lib/site/appearance'
import type { SiteSettings } from '@/lib/site/settings'
import { logoScale, wordmarkDrawing } from '@/lib/wordmark'
import { getDyeBook } from './site/dye-book'

/** The brand's wordmark for emails (scripts/brand/icons.mjs), three times the size it is shown at. */
const WORDMARK = { path: '/images/brand/wordmark-email.png', width: 138, height: 24 }

/** How emails look now: the store's colours (Settings, Appearance), its wordmark or logo (Settings, Store details) and who sells here. */
export function emailLook(settings: SiteSettings): EmailLook {
  const { store, contact, appearance } = settings
  const book = getDyeBook()
  const palette = book ? paletteOf(appearance, book) : null
  return {
    storeName: store.name,
    siteUrl: siteUrl(),
    wordmark: store.wordmark,
    picture: pictureOf(store),
    colours: palette
      ? { ground: palette.oxford, surface: palette.poplin, ink: palette.ink, muted: palette.graphite, hairline: palette.rule, accent: palette['madras-green'] }
      : { ground: '#ffffff', surface: '#ffffff', ink: '#000000', muted: '#000000', hairline: '#cccccc', accent: '#000000' },
    footer: [`${contact.legalName}, ${contact.registeredOffice}`],
  }
}

/** The store's own logo when it is a PNG (not every mail program draws WebP), else the drawn wordmark while the wordmark is its word. */
function pictureOf(store: SiteSettings['store']): EmailLook['picture'] {
  if (store.logo && /\.png(?:$|\?)/i.test(store.logo.src)) {
    const height = Math.round(WORDMARK.height * logoScale(store.logo))
    return { src: absoluteUrl(store.logo.src), width: Math.round((height * store.logo.width) / store.logo.height), height }
  }
  if (store.logo || !wordmarkDrawing(store.wordmark)) return null
  return { src: absoluteUrl(WORDMARK.path), width: WORDMARK.width, height: WORDMARK.height }
}
