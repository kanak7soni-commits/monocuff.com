import type { ReviewStatus } from '@/lib/reviews'
import { Chip, type ChipTone } from '@/ui/admin/StatusChip'

export const REVIEW_STATES: Record<ReviewStatus, readonly [label: string, tone: ChipTone]> = {
  pending: ['To check', 'attention'],
  published: ['Published', 'positive'],
  rejected: ['Not published', 'neutral'],
}

/** Where a review stands, in a word. */
export function ReviewStateChip({ status }: { status: ReviewStatus }) {
  const [label, tone] = REVIEW_STATES[status]
  return <Chip tone={tone}>{label}</Chip>
}
