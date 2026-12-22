import type { Metadata } from 'next'
import { HomeScreen } from '../HomeScreen'

export const metadata: Metadata = { title: 'Main content' }

/** /admin/site/home/men: the home page's photograph, headline, links, look, gifts and journal band (the shop sells men only, so its home page is the men's). */
export default function MenHomeScreen() {
  return <HomeScreen side="men" />
}
