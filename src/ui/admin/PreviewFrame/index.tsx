import { headers } from 'next/headers'
import Link from 'next/link'
import type { CSSProperties, ReactNode } from 'react'
import { appearanceStyle } from '@/lib/site/appearance'
import type { ShopScope } from '@/lib/sides'
import type { MenusSettings } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { getDyeBook } from '@/server/site/dye-book'
import { ShopFrame } from '@/ui/ShopFrame'
import { FramedPage, PhoneWidthProvider, PhoneWidthSwitch, PhoneWidthView } from './PhoneWidth'
import styles from './PreviewFrame.module.css'

export interface PreviewFrameProps {
  /** What is previewed: "the draft of Delivery". */
  what: string
  /** The editor to go back to ("/admin/site/pages/3"). */
  backHref: string
  /** View published page, when it is there ("/help/delivery"). */
  shopHref?: string | null
  /**
   * Nothing is waiting to be published: what is shown is what the shop shows ("Delivery"). The band
   * then says so rather than calling it a draft.
   */
  current?: boolean
  /** The page is a collection hidden from the shop (STITCHFORD.md §4.6): the band says so, whatever draft is waiting. */
  hidden?: boolean
  /** The shop page itself, rendered with the draft. */
  children: ReactNode
  /** An earlier version is shown, not the draft ("version 3, published on 21 October at 6 pm by Priya Nair", viewedVersion). */
  version?: string
  /** Said in place of the band's usual sentence, for a page that is not a draft of the site's words (a product). */
  text?: string
  /** The words of the way back ("Back to editor"). */
  backLabel?: string
  /** A band of its own in place of the Preview band (the staff preview of a side turned off or on, spec/SIDES.md §20.8). */
  band?: ReactNode
  /** The scope the shop's frame is drawn in, when it is not the live one. */
  scope?: ShopScope
  /** The menus and footer to draw the frame with, when what is previewed is a draft of them (`menusOnShop`). */
  menus?: MenusSettings
  /** A page that stands alone, without the shop's header and footer (the closed page). */
  alone?: boolean
}

/**
 * The frame of every staff-only preview (CONTENT.md, Drafts: "Preview"): a band across the top,
 * marked Preview, that says what is shown and that customers do not see it, with the way back to
 * the editor and to the page as it is on the shop, and a switch to a phone's width; then the shop's own frame (header, footer) around
 * the real shop page rendered with the draft. Previews live under /admin/preview/… (the
 * `(preview)` route group): only signed-in staff open them (content.view, src/proxy.ts and the
 * page itself), and like every office page they are noindex.
 *
 *   // src/app/(admin)/admin/(preview)/preview/pages/[id]/page.tsx
 *   <PreviewFrame what={`the draft of ${title}`} backHref={`/admin/site/pages/${id}`} shopHref={href}>
 *     <ContentPage page={draftPage} />
 *   </PreviewFrame>
 */
export async function PreviewFrame({ what, backHref, shopHref, current, hidden, version, text, backLabel, children, band, scope, menus, alone = false }: PreviewFrameProps) {
  // The office keeps its own palette (data-palette on its frame); the preview shows the shop's (Settings, Appearance).
  const book = getDyeBook()
  const palette = book ? appearanceStyle((await getSettings()).appearance, book) : {}
  const page = (
    <div data-palette="shop" style={palette as CSSProperties} className={styles.shop}>
      {alone ? children : <ShopFrame scope={scope} menus={menus}>{children}</ShopFrame>}
    </div>
  )
  // Shown at a phone's width, inside the frame the band's switch opens: the band is outside it.
  if ((await headers()).get('sec-fetch-dest') === 'iframe') return <FramedPage>{page}</FramedPage>
  return (
    <PhoneWidthProvider>
      {band ?? <PreviewBand what={what} backHref={backHref} shopHref={shopHref} current={current} hidden={hidden} version={version} text={text} backLabel={backLabel} />}
      <PhoneWidthView>{page}</PhoneWidthView>
    </PhoneWidthProvider>
  )
}

/** Said of a page or story about WhatsApp, which the shop leaves out while it does not offer it (src/lib/site/whatsapp.ts). */
export const offWithoutWhatsapp = (name: string) => `You are viewing ${name}. Customers cannot see it while the shop does not offer WhatsApp.`

/** The band alone (the style guide shows it; PreviewFrame puts it above the shop's frame). */
export function PreviewBand({ what, backHref, shopHref, current = false, hidden = false, version, text, backLabel = 'Back to editor' }: Omit<PreviewFrameProps, 'children'>) {
  return (
    <div className={styles.band} role="region" aria-label="Preview">
      <p className={styles.mark}>Preview</p>
      <p className={styles.text}>
        {version
          ? `You are viewing ${what} as it was in ${version}. Prices and details from Settings are as they are now.`
          : text
          ? text
          : hidden
            ? `You are viewing ${what}. Customers cannot see it while it is hidden from the shop.`
            : current ? `You are viewing ${what}, as customers see it now. There are no unpublished changes.` : `You are viewing ${what}. Customers cannot see it until it is published.`}
      </p>
      <div className={styles.links}>
        <PhoneWidthSwitch />
        <Link href={backHref} className={styles.link}>
          {backLabel}
        </Link>
        {shopHref ? (
          <a href={shopHref} target="_blank" rel="noopener" className={styles.link}>
            View published page<span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        ) : null}
      </div>
    </div>
  )
}
