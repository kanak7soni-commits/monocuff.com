import type { Metadata } from 'next'
import { HomeScreen } from '../HomeScreen'

export const metadata: Metadata = { title: 'Men’s home page' }

/** /admin/site/home/men: the Men home page's photograph, headline, links, look, gifts and journal band. */
export default function MenHomeScreen() {
  return <HomeScreen side="men" />
}
