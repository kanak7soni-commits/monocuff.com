import type { Metadata } from 'next'
import { BandsScreen } from '../HomeScreen'

export const metadata: Metadata = { title: 'Gifting and atelier bands' }

/** /admin/site/home/bands: the gifting band and the atelier band, shared by both home pages. */
export default function HomeBandsScreen() {
  return <BandsScreen />
}
