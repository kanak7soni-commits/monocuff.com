import { redirect } from 'next/navigation'

/** /admin/site/home/bands: where Why choose us and Services were edited before the home page had one screen. */
export default function HomeBandsScreen() {
  redirect('/admin/site/home')
}
