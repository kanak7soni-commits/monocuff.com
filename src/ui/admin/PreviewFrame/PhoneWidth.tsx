'use client'

import { createContext, use, useEffect, useState, type ReactNode } from 'react'
import styles from './PreviewFrame.module.css'

/*
 * The preview at a phone's width, on a computer: the band's switch puts the same address in a frame
 * 390 px wide, so the shop's own layout for phones is drawn, menus and drawers included. The framed
 * page leaves the band out (PreviewFrame reads that it is framed), and only previews may be framed,
 * by this site alone (next.config.ts).
 */

const PhoneWidthContext = createContext<{ phone: boolean; setPhone: (phone: boolean) => void } | null>(null)

/** Around the band and the page: which width is shown. */
export function PhoneWidthProvider({ children }: { children: ReactNode }) {
  const [phone, setPhone] = useState(false)
  return <PhoneWidthContext value={{ phone, setPhone }}>{children}</PhoneWidthContext>
}

/** The band's switch. Left out where there is no page to switch, and on phones, which are that width already. */
export function PhoneWidthSwitch() {
  const width = use(PhoneWidthContext)
  if (!width) return null
  return (
    <button type="button" className={styles.switch} aria-pressed={width.phone} onClick={() => width.setPhone(!width.phone)}>
      Phone width
    </button>
  )
}

/** The previewed page, or the frame that shows it at a phone's width. */
export function PhoneWidthView({ children }: { children: ReactNode }) {
  if (!use(PhoneWidthContext)?.phone) return children
  return (
    <div className={styles.stage}>
      <iframe src={window.location.href} title="Preview at phone width" className={styles.phone} />
    </div>
  )
}

/** In the frame, a link to another page opens in a tab of its own: the shop's pages may not be framed. */
export function FramedPage({ children }: { children: ReactNode }) {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (!(link instanceof HTMLAnchorElement) || event.defaultPrevented) return
      const url = new URL(link.href, window.location.href)
      if (url.pathname === window.location.pathname && url.hash) return
      event.preventDefault()
      window.open(url.href, '_blank', 'noopener')
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])
  return children
}
