/**
 * What the page shown when the whole site fails (src/app/global-error.tsx) states before any page has
 * been drawn in the tab: the starting content's brand and words. Every visitor's browser loads that
 * page with the first one, so it takes them from here, without the settings' checks and facts
 * (tests/unit/shop-scripts.test.ts, which also holds them to the starting settings).
 */

import { store } from '@/theme/store'
import type { Brand } from './settings'
import { telHref } from './telephone'

/** The starting words of the error page (Site, Standard wording); `care` is customer care's telephone, as a link. */
export const startingErrorWords = (care: string) => ({
  heading: 'Something went wrong',
  text: `Please try again. If the problem continues, contact customer care on ${care}.`,
})

export const STARTING_BRAND: Brand = { name: store.name, wordmark: store.wordmark, logo: null, logoDark: null }

export const STARTING_ERROR = startingErrorWords(`[${store.clientServices.phone}](${telHref(store.clientServices.phone)})`)
