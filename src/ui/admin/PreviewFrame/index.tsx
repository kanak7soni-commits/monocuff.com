import Link from 'next/link'
import type { CSSProperties, ReactNode } from 'react'
import { appearanceStyle } from '@/lib/site/appearance'
import type { ShopScope } from '@/lib/sides'
import { getSettings } from '@/server/site'
import { getDyeBook } from '@/server/site/dye-book'
import { ShopFrame } from '@/ui/ShopFrame'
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
  /** The page belongs to a category hidden from the shop (STITCHFORD.md §4.6): the band says so, whatever draft is waiting. */
  hidden?: boolean
  /** The shop page itself, rendered with the draft. */
  children: ReactNode
  /** Said in place of the band's usual sentence, for a page that is not a draft of the site's words (a product). */
  text?: string
  /** The words of the way back ("Back to editor"). */
  backLabel?: string
  /** A band of its own in place of the Preview band (the staff preview of a side turned off or on, spec/SIDES.md §20.8). */
  band?: ReactNode
  /** The scope the shop's frame is drawn in, when it is not the live one. */
  scope?: ShopScope
}

/**
 * The frame of every staff-only preview (CONTENT.md, Drafts: "Preview"): a band across the top,
 * marked Preview, that says what is shown and that customers do not see it, with the way back to
 * the editor and to the page as it is on the shop; then the shop's own frame (header, footer) around
 * the real shop page rendered with the draft. Previews live under /admin/preview/… (the
 * `(preview)` route group): only signed-in staff open them (content.view, src/proxy.ts and the
 * page itself), and like every office page they are noindex.
 *
 *   // src/app/(admin)/admin/(preview)/preview/pages/[id]/page.tsx
 *   <PreviewFrame what={`the draft of ${title}`} backHref={`/admin/site/pages/${id}`} shopHref={href}>
 *     <ContentPage page={draftPage} />
 *   </PreviewFrame>
 */
export async function PreviewFrame({ what, backHref, shopHref, current, hidden, text, backLabel, children, band, scope }: PreviewFrameProps) {
  // The office keeps its own palette (data-palette on its frame); the preview shows the shop's (Settings, Appearance).
  const book = getDyeBook()
  const palette = book ? appearanceStyle((await getSettings()).appearance, book) : {}
  return (
    <>
      {band ?? <PreviewBand what={what} backHref={backHref} shopHref={shopHref} current={current} hidden={hidden} text={text} backLabel={backLabel} />}
      <div data-palette="shop" style={palette as CSSProperties} className={styles.shop}>
        <ShopFrame scope={scope}>{children}</ShopFrame>
      </div>
    </>
  )
}

/** The band alone (the style guide shows it; PreviewFrame puts it above the shop's frame). */
export function PreviewBand({ what, backHref, shopHref, current = false, hidden = false, text, backLabel = 'Back to editor' }: Omit<PreviewFrameProps, 'children'>) {
  return (
    <div className={styles.band} role="region" aria-label="Preview">
      <p className={styles.mark}>Preview</p>
      <p className={styles.text}>
        {text
          ? text
          : hidden
            ? `You are viewing ${what}. Customers cannot see it while its category is hidden.`
            : current ? `You are viewing ${what}, as customers see it now. There are no unpublished changes.` : `You are viewing ${what}. Customers cannot see it until it is published.`}
      </p>
      <p className={styles.links}>
        <Link href={backHref} className={styles.link}>
          {backLabel}
        </Link>
        {shopHref ? (
          <a href={shopHref} target="_blank" rel="noopener" className={styles.link}>
            View published page<span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        ) : null}
      </p>
    </div>
  )
}
