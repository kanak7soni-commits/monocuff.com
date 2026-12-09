import { notFound } from 'next/navigation'

/**
 * Any office address no page answers (/admin/ordrs, /admin/stock/12/oops): the office's own
 * "We can’t find that" (../not-found.tsx), inside the office's frame, rather than the shop's page.
 * Without it, a one-segment address such as /admin/ordrs would be taken by the shop's
 * /[side]/[category] route. Section pages and their detail pages (orders/[number]) are more
 * specific, so they always win over this one.
 */
export default function MissingOfficePage(): never {
  notFound()
}
