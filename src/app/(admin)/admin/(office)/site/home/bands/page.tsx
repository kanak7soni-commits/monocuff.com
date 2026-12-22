import type { Metadata } from 'next'
import { BandsScreen } from '../HomeScreen'

export const metadata: Metadata = { title: 'Why choose us and services' }

/** /admin/site/home/bands: Our services, the band both home pages share. */
export default function HomeBandsScreen() {
  return <BandsScreen />
}
