import { notFound } from 'next/navigation'

/**
 * Where src/proxy.ts sends a request for an invoice the viewer cannot open (another customer's
 * order, or one that does not exist): the plain print frame with "We can't find that invoice"
 * (../../not-found.tsx). The page is static and ends in notFound() when it is prerendered, so it is
 * answered with a real 404.
 */
export default function InvoiceUnavailable(): never {
  notFound()
}
