import { askAgain } from './ask-again'
import styles from './LostFiles.module.css'

const WORDS = 'This page has not finished loading. Please check your internet connection.'
const RELOAD = 'Reload page'

/**
 * Asks again for the scripts and stylesheets of the page that were lost on the way. First in <body> (the root layout), so it
 * hears of every one.
 *
 * A page has about twenty scripts, and on a weak connection, or as a phone goes from Wi-Fi to mobile data, one of them can be
 * lost. Neither the browser nor the framework asks for it again: the page looked whole, and sizes, Add to bag and Pay did
 * nothing until it was loaded again. Now it is asked for after 1, 2, 5, 10, 20 and then every 30 seconds, and at once as the
 * connection comes back. The second time, and whenever something is still missing after 20 seconds, a notice at the foot of the
 * page says so, with a way to load it again; it goes by itself once everything is there. What has been typed meanwhile stays,
 * and a form that has been sent is answered then (ShopForm). A page that was itself broken off on the way says so in the same
 * words.
 */
export function LostFiles() {
  return <script dangerouslySetInnerHTML={{ __html: askAgain({ look: styles.notice!, words: WORDS, action: RELOAD }) }} />
}
