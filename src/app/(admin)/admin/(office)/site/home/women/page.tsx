import type { Metadata } from 'next'
import { HomeScreen } from '../HomeScreen'

export const metadata: Metadata = { title: 'Women’s home page' }

/** /admin/site/home/women: the Women home page's photograph, headline, links, look, gifts and journal band. */
export default function WomenHomeScreen() {
  return <HomeScreen side="women" />
}
