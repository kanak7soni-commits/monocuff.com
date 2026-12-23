/**
 * A route's `generateStaticParams` list, never empty. With Cache Components an empty list fails the
 * build (node_modules/next/dist/docs, generate-static-params "With Cache Components"), and the
 * office can empty any of them: every product archived, every fabric removed, no story published,
 * a store that starts with no catalogue. With nothing to list, the route gets the one placeholder
 * address, which its page answers with 404 like any unknown address, so nothing done in the office
 * can stop the shop from building.
 */
export const NO_PAGE = 'none'

export function atLeastOne<T>(params: readonly T[], placeholder: T): T[] {
  return params.length ? [...params] : [placeholder]
}

/** `atLeastOne` for the shop's `[slug]` routes: each slug as `{ slug }`, or `{ slug: 'none' }`. */
export function slugParams(slugs: readonly string[]): { slug: string }[] {
  return atLeastOne(
    slugs.map((slug) => ({ slug })),
    { slug: NO_PAGE },
  )
}
