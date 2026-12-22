import { HOME_CHOICE, SHOP_SCREENS, type LinkChoice } from '@/lib/site/links'

/** What the demos' links can open: a few of each group, one of them hidden and one not published. */
export const LINK_CHOICES: readonly LinkChoice[] = [
  HOME_CHOICE,
  { href: '/help/delivery', name: 'Delivery', group: 'Pages' },
  { href: '/help/returns', name: 'Returns and refunds', group: 'Pages' },
  { href: '/help/contact', name: 'Contact us', group: 'Pages' },
  { href: '/help/size-guide', name: 'Size guide', group: 'Pages' },
  { href: '/legal/cookies', name: 'Cookies', group: 'Pages' },
  { href: '/offers/diwali', name: 'Diwali', group: 'Pages', off: 'unpublished' },
  ...SHOP_SCREENS,
  { href: '/men/oxford-shirts', name: 'Oxford shirts', group: 'Collections' },
  { href: '/men/t-shirts', name: 'T-shirts', group: 'Collections', off: 'hidden' },
  { href: '/products/the-oxford-shirt', name: 'The Oxford Shirt', group: 'Products' },
  { href: '/fabrics/oxford-cotton', name: 'Oxford cotton', group: 'Fabrics' },
  { href: '/journal', name: 'Journal', group: 'Journal' },
]
