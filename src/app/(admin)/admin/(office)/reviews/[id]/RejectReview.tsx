'use client'

import { rejectReviewAction } from '@/app/actions/admin/reviews'
import { REJECTION_REASONS } from '@/lib/reviews'
import { FormDialog } from '@/ui/admin/FormDialog'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'

/** Asks why a review is not published: only what breaks the guidelines, never a low rating. */
export function RejectReview({ hidden, published }: { hidden: Record<string, string>; published: boolean }) {
  const label = published ? 'Remove from website' : 'Do not publish'
  return (
    <FormDialog
      title={published ? 'Remove this review from the website?' : 'Do not publish this review?'}
      confirmLabel={label}
      pendingLabel="Saving"
      trigger={{ label, variant: 'secondary' }}
      hidden={hidden}
      action={rejectReviewAction}
      fieldNames={['reason']}
      intro="The customer can see the reason in their account, change the review and submit it again. A low rating or an unfavourable opinion is not a reason."
    >
      {({ errors, pending }) => (
        <Field id="review-reason" label="Reason" error={errors.reason}>
          {(control) => (
            <Select {...control} name="reason" defaultValue="" disabled={pending} data-autofocus>
              <option value="" disabled>
                Choose a reason
              </option>
              {REJECTION_REASONS.map((reason) => (
                <option key={reason.value} value={reason.value}>
                  {reason.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
    </FormDialog>
  )
}
