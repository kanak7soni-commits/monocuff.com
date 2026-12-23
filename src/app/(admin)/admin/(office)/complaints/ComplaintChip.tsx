import { COMPLAINT_STATES, complaintDue, complaintState, type ComplaintDates } from '@/lib/complaints'
import { Chip } from '@/ui/admin/StatusChip'

/** Where a complaint has reached: to acknowledge, to answer (overdue once its date has passed) or answered. */
export function ComplaintChip({ complaint, now }: { complaint: ComplaintDates; now: Date }) {
  const state = complaintState(complaint)
  const late = complaintDue(complaint, now)?.late
  return <Chip tone={state === 'answered' ? 'positive' : late ? 'negative' : 'attention'}>{late ? `${COMPLAINT_STATES[state]}, overdue` : COMPLAINT_STATES[state]}</Chip>
}
