import type { SocialLink } from '@/lib/site/settings'
import { socialName, type SocialService } from '@/lib/site/social'
import { Icon, type IconName } from '@/ui/Icon'
import styles from './SocialLinks.module.css'

const ICONS = { instagram: 'instagram', facebook: 'facebook', youtube: 'youtube', x: 'x-social', pinterest: 'pinterest', linkedin: 'linkedin', other: 'globe' } as const satisfies Record<SocialService, IconName>

/**
 * The store's pages on social media (Site, Menus and footer), each named beside its icon, in the
 * order the office gives them: in the footer and the phone menu. Nothing while there are none.
 */
export function SocialLinks({ links, className }: { links: readonly SocialLink[]; className?: string }) {
  if (links.length === 0) return null
  return (
    <ul aria-label="Social media" className={className ? `${styles.list} ${className}` : styles.list}>
      {links.map((link, index) => (
        <li key={`${index}-${link.href}`}>
          <a href={link.href} className={styles.link}>
            <Icon name={ICONS[link.service]} size={18} strokeWidth={1.4} />
            {socialName(link)}
          </a>
        </li>
      ))}
    </ul>
  )
}
