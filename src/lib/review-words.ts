/**
 * What a review is asked, in the words and lengths its form and the product page show. Apart from the
 * check of what was written (./reviews, with Zod), so that a customer's browser loads only these
 * (tests/unit/shop-scripts.test.ts).
 */

/** From best to worst, as the form offers them. */
export const RATINGS = [5, 4, 3, 2, 1] as const
export type Rating = (typeof RATINGS)[number]

export const RATING_WORDS: Record<Rating, string> = { 5: 'Excellent', 4: 'Good', 3: 'Average', 2: 'Poor', 1: 'Very poor' }

export const FITS = ['small', 'true', 'large'] as const
export type Fit = (typeof FITS)[number]

export const FIT_LABELS: Record<Fit, string> = { small: 'Runs small', true: 'True to size', large: 'Runs large' }

export const TITLE_MAX = 80
export const BODY_MIN = 20
export const BODY_MAX = 1_500
