import Link from 'next/link'
import type { ReactNode } from 'react'
import { ShopFrame } from '@/ui/ShopFrame'
import styles from './PreviewFrame.module.css'

export interface PreviewFrameProps {
  /** What is previewed: "the draft of Delivery". */
  what: string
  /** The editor to go back to ("/admin/site/pages/3"). */
  backHref: string
  /** The page on the shop now, when it is there ("/help/delivery"). */
  shopHref?: string | null
  /**
   * Nothing is waiting to be published: what is shown is what the shop shows ("Delivery"). The band
   * then says so rather than calling it a draft.
   */
  current?: boolean
  /** The shop page itself, rendered with the draft. */
  children: ReactNode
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
export function PreviewFrame({ what, backHref, shopHref, current, children }: PreviewFrameProps) {
  return (
    <>
      <PreviewBand what={what} backHref={backHref} shopHref={shopHref} current={current} />
      <ShopFrame>{children}</ShopFrame>
    </>
  )
}

/** The band alone (the style guide shows it; PreviewFrame puts it above the shop's frame). */
export function PreviewBand({ what, backHref, shopHref, current = false }: Omit<PreviewFrameProps, 'children'>) {
  return (
    <div className={styles.band} role="region" aria-label="Preview">
      <p className={styles.mark}>Preview</p>
      <p className={styles.text}>
        {current ? `This is ${what}. It has no draft waiting, so customers see the same on the shop.` : `This is ${what}, as customers will see it once it is published. It is not on the shop yet.`}
      </p>
      <p className={styles.links}>
        <Link href={backHref} className={styles.link}>
          Back to the editor
        </Link>
        {shopHref ? (
          <a href={shopHref} target="_blank" rel="noopener" className={styles.link}>
            The page on the shop now<span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        ) : null}
      </p>
    </div>
  )
}
