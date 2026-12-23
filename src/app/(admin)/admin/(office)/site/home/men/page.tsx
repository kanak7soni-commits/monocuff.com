import { redirect } from 'next/navigation'

/** /admin/site/home/men: where part of the home page was edited before it had one screen. */
export default function MenHomeScreen() {
  redirect('/admin/site/home')
}
