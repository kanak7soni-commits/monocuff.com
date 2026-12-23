import { describe, expect, it } from 'vitest'
import { BODY_MAX, TITLE_MAX } from '@/lib/review-words'
import { averageTenths, fitSummary, ratingSentence, ratingText, REJECTION_REASONS, rejectionReason, reviewerName, reviewSchema, type ReviewInput } from '@/lib/reviews'
import { voiceProblems } from '../voice'

const review = (fields: Partial<Record<keyof ReviewInput, unknown>> = {}) =>
  reviewSchema.safeParse({ rating: 4, title: 'Keeps its shape', body: 'The collar stays neat after several washes.', fit: 'true', ...fields })

/** The message for a field, or null when the review is accepted. */
function problem(fields: Partial<Record<keyof ReviewInput, unknown>>, field: keyof ReviewInput): string | null {
  const result = review(fields)
  return result.success ? null : (result.error.issues.find((issue) => issue.path[0] === field)?.message ?? null)
}

describe('what a customer writes', () => {
  it('keeps a review as typed, with its spaces tidied and its paragraphs kept', () => {
    const result = review({ title: '  Keeps   its\nshape ', body: '  The collar stays neat.  \r\n\r\n\r\n\r\nI wash it  cold.\n' })
    expect(result.data).toEqual({ rating: 4, title: 'Keeps its shape', body: 'The collar stays neat.\n\nI wash it cold.', fit: 'true' })
  })

  it('asks for a rating from 1 to 5', () => {
    for (const rating of [undefined, null, '', 0, 6, 4.5, 'good']) expect(problem({ rating }, 'rating')).toBe('Please choose a rating.')
    expect(review({ rating: '5' }).data?.rating).toBe(5)
  })

  it('asks for enough words and not too many, counting what is left after tidying', () => {
    expect(problem({ body: 'Very good.' }, 'body')).toBe('Please write at least 20 characters.')
    expect(problem({ body: `Good.${' '.repeat(40)}` }, 'body')).toBe('Please write at least 20 characters.')
    expect(problem({ body: 'a'.repeat(BODY_MAX + 1) }, 'body')).toBe('Please keep your review to 1,500 characters.')
    expect(problem({ title: 'a'.repeat(TITLE_MAX + 1) }, 'title')).toBe('Please keep the title to 80 characters.')
    // However long the text pasted is.
    expect(problem({ body: 'a'.repeat(25_000) }, 'body')).toBe('Please keep your review to 1,500 characters.')
    expect(problem({ title: 'a'.repeat(25_000) }, 'title')).toBe('Please keep the title to 80 characters.')
  })

  it('leaves out the title and the fit when they are not given, and refuses an unknown fit', () => {
    const result = reviewSchema.safeParse({ rating: 3, body: 'A comfortable shirt for the office.' })
    expect(result.data).toMatchObject({ title: '', fit: null })
    expect(review({ fit: 'huge' }).success).toBe(false)
  })

  it('removes characters that draw nothing or turn the text round', () => {
    expect(review({ body: 'A \u202Ecomfortable\u202C shirt\u200B for the office.\u0007' }).data?.body).toBe('A comfortable shirt for the office.')
  })
})

describe('what the shop shows', () => {
  it('works the average out in tenths', () => {
    expect(averageTenths([])).toBeNull()
    expect(averageTenths([5])).toBe(50)
    expect(averageTenths([5, 4, 4])).toBe(43)
    expect(averageTenths([5, 5, 4])).toBe(47)
  })

  it('writes the rating as a figure and as a sentence', () => {
    expect(ratingText(50)).toBe('5.0')
    expect(ratingText(43)).toBe('4.3')
    expect(ratingSentence(43, 1)).toBe('Rated 4.3 out of 5 from 1 review')
    expect(ratingSentence(43, 1_204)).toBe('Rated 4.3 out of 5 from 1,204 reviews')
  })

  it('says how an item fits once enough customers agree', () => {
    expect(fitSummary({ small: 0, true: 2, large: 0 })).toBeNull()
    expect(fitSummary({ small: 0, true: 3, large: 0 })).toBe('Customers say it is true to size.')
    expect(fitSummary({ small: 1, true: 3, large: 1 })).toBe('Most customers say it is true to size.')
    expect(fitSummary({ small: 3, true: 1, large: 0 })).toBe('Most customers say it runs small. Please consider a size up.')
    expect(fitSummary({ small: 0, true: 0, large: 4 })).toBe('Customers say it runs large. Please consider a size down.')
    // Two and two: no side has more than half.
    expect(fitSummary({ small: 2, true: 2, large: 0 })).toBeNull()
  })

  it('signs a review with a first name and an initial, never the whole name', () => {
    expect(reviewerName('Meera Iyer')).toBe('Meera I.')
    expect(reviewerName('  Dr. Meera   Lakshmi Iyer ')).toBe('Meera I.')
    expect(reviewerName('Meera')).toBe('Meera')
    expect(reviewerName('Kabir de Souza')).toBe('Kabir S.')
    expect(reviewerName('R. Venkatesh')).toBe('Venkatesh R.')
    expect(reviewerName('मीरा अय्यर')).toBe('मीरा अ.')
    expect(reviewerName('')).toBe('Customer')
    // An honorific on its own is a name.
    expect(reviewerName('Shri')).toBe('Shri')
  })
})

describe('why a review is not published', () => {
  it('tells the customer each reason in a sentence, and never names a low rating as one', () => {
    for (const { value, label, told } of REJECTION_REASONS) {
      expect(rejectionReason(value)).toMatchObject({ value, label, told })
      expect(told).toMatch(/^[A-Z].*\.$/)
      expect(`${label} ${told}`).not.toMatch(/rating|negative|unfavourable|opinion/i)
      expect(voiceProblems(`${label}. ${told}`)).toEqual([])
    }
    expect(rejectionReason('low-rating')).toBeNull()
    expect(rejectionReason(undefined)).toBeNull()
  })
})
