import type { DiscountState } from '@/lib/admin-discounts'
import { Chip, type ChipTone } from '@/ui/admin/StatusChip'

const STATES: Record<DiscountState, readonly [label: string, tone: ChipTone]> = {
  active: ['Active', 'positive'],
  scheduled: ['Scheduled', 'attention'],
  paused: ['Paused', 'neutral'],
  redeemed: ['Fully redeemed', 'neutral'],
  ended: ['Ended', 'neutral'],
}

/** Whether customers can use a discount now, in a word. */
export function DiscountStateChip({ state }: { state: DiscountState }) {
  const [label, tone] = STATES[state]
  return <Chip tone={tone}>{label}</Chip>
}
