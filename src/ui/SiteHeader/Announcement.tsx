import Link from 'next/link'
import { isSitePath } from '@/content/text'
import { linkKind } from '@/lib/site/fields'
import type { AnnouncementSettings } from '@/lib/site/settings'
import styles from './SiteHeader.module.css'

/**
 * The line above the header on every page (Site, Announcement in the office): the long line with
 * its link from 768 px, the short line on phones. Nothing at all when it is turned off. Its words
 * come from getSettings() (cached, in the static shell; the office expires it on save), with any
 * facts already filled in.
 */
export function AnnouncementBar({ announcement }: { announcement: AnnouncementSettings }) {
  if (!announcement.on) return null
  const { href, label } = announcement.link
  return (
    <div className={styles.announcement}>
      <p className={styles.announceLong}>
        <span>{announcement.text}</span>
        {/* An address of a kind the office refuses (never saved through it) is left out rather than linked. */}
        {!linkKind(href) ? null : isSitePath(href) ? <Link href={href}>{label}</Link> : <a href={href}>{label}</a>}
      </p>
      <p className={styles.announceShort}>{announcement.shortText}</p>
    </div>
  )
}
