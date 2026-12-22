import type { ReactNode } from 'react'
import styles from './Icon.module.css'

/*
 * The Selvedge icon set: drawn on a 20 px grid with 1.3 px strokes and square (butt) ends,
 * matching the boards (pass `strokeWidth={1.4}` for icons drawn below 16 px). Stroke and fill
 * follow `currentColor`, so an icon takes the colour of the text beside it.
 */

const filled = { fill: 'currentColor', stroke: 'none' } as const

const paths = {
  search: (
    <>
      <circle cx="9" cy="9" r="5.8" />
      <path d="M13.3 13.3 17.5 17.5" />
    </>
  ),
  account: (
    <>
      <circle cx="10" cy="7" r="3.4" />
      <path d="M3.5 17.5c1-3.4 3.6-5 6.5-5s5.5 1.6 6.5 5" />
    </>
  ),
  heart: (
    <path d="M10 16.8C4.6 12.9 2.6 10.3 2.6 7.6 2.6 5.5 4.2 4 6.1 4c1.6 0 3 .9 3.9 2.3C10.9 4.9 12.3 4 13.9 4c1.9 0 3.5 1.5 3.5 3.6 0 2.7-2 5.3-7.4 9.2Z" />
  ),
  'heart-filled': (
    <path
      fill="currentColor"
      d="M10 16.8C4.6 12.9 2.6 10.3 2.6 7.6 2.6 5.5 4.2 4 6.1 4c1.6 0 3 .9 3.9 2.3C10.9 4.9 12.3 4 13.9 4c1.9 0 3.5 1.5 3.5 3.6 0 2.7-2 5.3-7.4 9.2Z"
    />
  ),
  bag: (
    <>
      <path d="M4 7h12l-1 11H5Z" />
      <path d="M7.5 7V5.5a2.5 2.5 0 0 1 5 0V7" />
    </>
  ),
  close: <path d="M4.5 4.5l11 11M15.5 4.5l-11 11" />,
  'chevron-down': <path d="M5 7.5 10 12.5l5-5" />,
  'chevron-right': <path d="M7.5 5 12.5 10l-5 5" />,
  'chevron-left': <path d="M12.5 5 7.5 10l5 5" />,
  'arrow-right': <path d="M3 10h13M11.5 5.5 16 10l-4.5 4.5" />,
  check: <path d="M4.5 10.5 8.5 14.5 15.5 6" />,
  'check-circle': (
    <>
      <circle cx="10" cy="10" r="8.3" />
      <path d="M6.3 10.2 8.8 12.6 13.8 7.6" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="9" width="12" height="9" />
      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
    </>
  ),
  menu: <path d="M2.5 6h15M2.5 10h15M2.5 14h15" />,
  plus: <path d="M10 4v12M4 10h12" />,
  minus: <path d="M4 10h12" />,
  truck: (
    <>
      <path d="M3.3 14H1.5V4.5h10V14" />
      <path d="M6.5 14h6.4" />
      <path d="M11.5 7.5h3.7l2.3 3V14h-1.4" />
      <circle cx="4.9" cy="14.4" r="1.6" />
      <circle cx="14.5" cy="14.4" r="1.6" />
    </>
  ),
  return: <path d="M7 5 3.5 8.5 7 12M3.5 8.5H12a4.5 4.5 0 0 1 0 9H9" />,
  ruler: (
    <>
      <rect x="1.5" y="7" width="17" height="6" />
      <path d="M5 7v3M8.5 7v2M12 7v3M15.5 7v2" strokeWidth="1.1" />
    </>
  ),
  scissors: (
    <>
      <circle cx="6" cy="14.5" r="2.5" />
      <circle cx="14" cy="14.5" r="2.5" />
      <path d="M7.8 12.7 15.5 2.5M12.2 12.7 4.5 2.5" />
    </>
  ),
  whatsapp: (
    <>
      <path strokeLinejoin="round" d="M10 2.8a7.2 7.2 0 0 0-6.2 10.9L2.8 17.2l3.6-1a7.2 7.2 0 1 0 3.6-13.4Z" />
      <path {...filled} d="M7.4 7.2c.3 2.4 2.1 4.6 5 5.5l.9-1.4-1.6-.9-.8.7c-.9-.4-1.6-1.1-2-2l.7-.8-.8-1.6Z" />
    </>
  ),
  phone: (
    <path
      strokeLinejoin="round"
      d="M6.4 2.8 8.5 6.4 6.9 8.1c1 2.2 2.8 4 5 5l1.7-1.6 3.6 2.1-1 2.7c-.3.7-1 1.1-1.8 1C8.5 16.7 3.3 11.5 2.7 5.6c-.1-.8.3-1.5 1-1.8Z"
    />
  ),
  'map-pin': (
    <>
      <path d="M10 18c-3.6-4-5.6-7-5.6-9.6a5.6 5.6 0 0 1 11.2 0C15.6 11 13.6 14 10 18Z" />
      <circle cx="10" cy="8.4" r="2.1" />
    </>
  ),
  info: (
    <>
      <circle cx="10" cy="10" r="8.3" />
      <path d="M10 8.8v5.6" strokeWidth="1.6" />
      <circle {...filled} cx="10" cy="5.8" r="1" />
    </>
  ),
  alert: (
    <>
      <circle cx="10" cy="10" r="8.3" />
      <path d="M10 5.6v5.6" strokeWidth="1.6" />
      <circle {...filled} cx="10" cy="14.2" r="1" />
    </>
  ),
  filter: (
    <>
      <path d="M3 5h2.2M8.8 5H17M3 10h8.2M14.8 10H17M3 15h4.2M10.8 15H17" />
      <circle cx="7" cy="5" r="1.8" />
      <circle cx="13" cy="10" r="1.8" />
      <circle cx="9" cy="15" r="1.8" />
    </>
  ),
  qr: (
    <>
      <path d="M2.5 2.5h5.5V8H2.5ZM12 2.5h5.5V8H12ZM2.5 12H8v5.5H2.5Z" />
      <path {...filled} d="M4.5 4.5H6V6H4.5ZM14 4.5h1.5V6H14ZM4.5 14H6v1.5H4.5ZM12 12h2.5v2.5H12ZM14.5 14.5H17V17h-2.5ZM16 11h1.5v1.5H16ZM11 16h1.5v1.5H11Z" />
    </>
  ),
  card: (
    <>
      <rect x="2" y="4.5" width="16" height="11" />
      <path d="M2 8h16M4.5 12.5h4" />
    </>
  ),
  bank: (
    <>
      <path d="M2.5 7.5 10 3.5l7.5 4Z" />
      <path d="M4.5 9.5V15M8.2 9.5V15M11.8 9.5V15M15.5 9.5V15M2.5 17h15" />
    </>
  ),
  upi: (
    <>
      <path d="M6.5 2.5h7v15h-7Z" />
      <path d="M8.5 6h3.5M8.5 7.9h3.5M8.9 6c1.7 0 2.5.8 2.5 1.9s-.8 2-2.5 2h-.4l2.9 3.3" strokeWidth="1.1" />
      <path d="M9.2 15.5h1.6" />
    </>
  ),
  clock: (
    <>
      <circle cx="10" cy="10" r="7.6" />
      <path d="M10 5.8V10l2.8 1.8" />
    </>
  ),
  gift: (
    <>
      <path d="M3.5 9h13v8.5h-13ZM2.5 6h15v3h-15ZM10 6v11.5" />
      <path d="M10 6C9 3.6 6.2 3.2 6.2 4.8 6.2 5.8 8 6 10 6Zm0 0c1-2.4 3.8-2.8 3.8-1.2 0 1-1.8 1.2-3.8 1.2Z" />
    </>
  ),
  /* Further marks drawn on the boards, for wave-two components. */
  parcel: (
    <path strokeLinejoin="round" d="M3 6.5 10 3l7 3.5v7L10 17l-7-3.5Zm0 0L10 10l7-3.5M10 10v7" />
  ),
  calendar: (
    <>
      <rect x="3" y="4.5" width="14" height="13" />
      <path d="M3 8.5h14M7 2.5v4M13 2.5v4" />
    </>
  ),
  needle: (
    <>
      <path d="M16.5 3.5 5 15l-1.5 1.5M14 3.5a2 2 0 0 1 2.5 2.5" />
      <path d="M16 4c-3 1-7 3-9 8" strokeWidth="1" strokeDasharray="1.5 1.5" />
    </>
  ),
  share: (
    <>
      <path d="M10 3v10M6 6.5 10 2.5l4 4" />
      <path d="M5 9.5H3.5v8h13v-8H15" />
    </>
  ),
  star: <path {...filled} d="M10 1.5 12.6 7l6 .7-4.4 4.1 1.2 6L10 14.8 4.6 17.8l1.2-6L1.4 7.7l6-.7Z" />,
  expand: <path d="M3 8V3h5M12 3h5v5M17 12v5h-5M8 17H3v-5" />,
  mobile: (
    <>
      <rect x="5" y="2.5" width="10" height="15" rx="1.5" />
      <path d="M8.5 14.5h3" />
    </>
  ),
  /* Social media services: each a plain drawing of its own on this grid (a camera, a player, a letter in a frame), not the service's logo. */
  instagram: (
    <>
      <rect x="3" y="3" width="14" height="14" />
      <circle cx="10" cy="10" r="3.4" />
      <circle {...filled} cx="14.2" cy="5.8" r="0.9" />
    </>
  ),
  facebook: (
    <>
      <rect x="3" y="3" width="14" height="14" />
      <path d="M13.4 6.4H12a1.9 1.9 0 0 0-1.9 1.9V17M8 10.6h4.8" />
    </>
  ),
  youtube: (
    <>
      <rect x="2" y="4.5" width="16" height="11" />
      <path {...filled} d="M8.3 7.4 12.6 10l-4.3 2.6Z" />
    </>
  ),
  'x-social': (
    <>
      <rect x="3" y="3" width="14" height="14" />
      <path d="M6.8 6.6 13.2 13.4M13.2 6.6 6.8 13.4" />
    </>
  ),
  pinterest: (
    <>
      <circle cx="10" cy="10" r="7.6" />
      <path d="M8.2 15.2V6.3h2.3a2.5 2.5 0 0 1 0 5H8.2" />
    </>
  ),
  linkedin: (
    <>
      <rect x="3" y="3" width="14" height="14" />
      <path d="M6.8 9v5.2M9.8 14.2V9M9.8 11.2A1.8 1.8 0 0 1 13.4 11.2v3" />
      <circle {...filled} cx="6.8" cy="6.6" r="0.9" />
    </>
  ),
  globe: (
    <>
      <circle cx="10" cy="10" r="7.6" />
      <path d="M2.4 10h15.2M10 2.4c-4.4 4.4-4.4 10.8 0 15.2M10 2.4c4.4 4.4 4.4 10.8 0 15.2" />
    </>
  ),
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof paths

/** Every icon name, in the order above (used by the style guide). */
export const iconNames = Object.keys(paths) as IconName[]

export interface IconProps {
  name: IconName
  /** Rendered size in px; the drawing scales from its 20 px grid. */
  size?: number
  className?: string
  /** A spoken name. Without it the icon is decorative and hidden from assistive technology. */
  title?: string
  /** Stroke weight on the 20 px grid: 1.3 (default) or 1.4 for small sizes. */
  strokeWidth?: 1.3 | 1.4
}

export function Icon({ name, size = 20, className, title, strokeWidth = 1.3 }: IconProps) {
  const a11y = title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true as const }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      focusable="false"
      className={className ? `${styles.icon} ${className}` : styles.icon}
      {...a11y}
    >
      {paths[name]}
    </svg>
  )
}
