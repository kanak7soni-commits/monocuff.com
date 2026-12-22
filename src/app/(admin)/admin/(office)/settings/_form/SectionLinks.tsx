import Link from 'next/link'
import styles from './settings-form.module.css'

export interface SectionLink {
  href: string
  label: string
}

/** At the top of a long settings screen: its parts, and where the related settings are. */
export function SectionLinks({ parts, related }: { parts: readonly SectionLink[]; related: readonly SectionLink[] }) {
  return (
    <div className={styles.links}>
      <nav aria-label="On this screen">
        <ul className={styles.linksRow}>
          {parts.map((part) => (
            <li key={part.href}>
              <a href={part.href}>{part.label}</a>
            </li>
          ))}
        </ul>
      </nav>
      <nav aria-label="Related settings">
        <ul className={styles.linksRow}>
          <li className={styles.linksLead} aria-hidden="true">
            Related settings
          </li>
          {related.map((link) => (
            <li key={link.href}>
              <Link href={link.href}>{link.label}</Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
