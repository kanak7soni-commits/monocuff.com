import { serializeJsonLd, type JsonLdDocument } from '@/lib/structured-data'

export interface JsonLdProps {
  /** One document or several, from the builders in '@/lib/structured-data'. */
  data: JsonLdDocument | JsonLdDocument[]
  id?: string
}

/**
 * Structured data for search engines, as `<script type="application/ld+json">`. The JSON is
 * escaped by `serializeJsonLd` (`<`, `>` and `&` become Unicode escapes), so catalogue text can never end
 * the element early. It is data, not executable script, so the Content-Security-Policy does not
 * apply to it and `next/script` is not needed.
 */
export function JsonLd({ data, id }: JsonLdProps) {
  return <script id={id} type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />
}
