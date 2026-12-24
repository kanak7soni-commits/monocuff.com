import Link from 'next/link'
import type { ReactNode } from 'react'
import { isSitePath } from '@/content/text'
import { linkKind } from '@/lib/site/link-kind'
import type { AnnouncementWords } from '@/lib/site/settings'
import { Typeset } from '@/ui/Typeset'
import styles from './AnnouncementBar.module.css'

/**
 * The line above the header (Site, Announcement in the office): from 768 px the full text with its
 * link after it; on phones the short text, or the full one when there is none, which is itself the
 * link. Pass what getAnnouncement() answers, the usual announcement or the one for certain days: null shows nothing.
 * `words` leaves the link out (checkout, where the customer stays with the order).
 */
export function AnnouncementBar({ announcement, words = false }: { announcement: AnnouncementWords | null; words?: boolean }) {
  if (!announcement) return null
  const { href, label } = announcement.link
  // An address of a kind the office refuses (never saved through it) is left out rather than linked.
  const linked = !words && Boolean(label) && linkKind(href) !== null
  return (
    <div className={styles.bar}>
      <p className={styles.long}>
        <span>
          <Typeset text={announcement.text} />
        </span>
        {linked ? (
          <AnnouncementLink href={href}>
            <Typeset text={label} />
          </AnnouncementLink>
        ) : null}
      </p>
      <p className={styles.short}>
        {linked ? (
          <AnnouncementLink href={href}>
            <Typeset text={announcement.shortText || announcement.text} />
          </AnnouncementLink>
        ) : (
          <Typeset text={announcement.shortText || announcement.text} />
        )}
      </p>
    </div>
  )
}

function AnnouncementLink({ href, children }: { href: string; children: ReactNode }) {
  return isSitePath(href) ? <Link href={href}>{children}</Link> : <a href={href}>{children}</a>
}
