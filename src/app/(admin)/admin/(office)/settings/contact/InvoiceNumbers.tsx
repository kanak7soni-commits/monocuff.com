import { changeNextInvoiceAction } from '@/app/actions/admin/invoices'
import { documentNumber } from '@/lib/invoice'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'

/** The next invoice number and, for owners, the way to move it on: apart from the form, as it is used up with every order packed. */
export function InvoiceNumbers({ prefix, counter, canEdit }: { prefix: string; counter: { year: string; last: number }; canEdit: boolean }) {
  const next = counter.last + 1
  return (
    <AdminSection
      id="next-invoice-number"
      title="Next invoice number"
      description={`The next invoice will be ${documentNumber(prefix, counter.year, next)}. Invoices are numbered in order, starting again from 1 on 1 April each year. Credit notes for refunds have a series of their own.`}
    >
      {canEdit ? (
        <ConfirmDialog
          trigger={{ label: 'Change the next number', variant: 'secondary' }}
          title="Change the next invoice number"
          confirmLabel="Save the next number"
          pendingLabel="Saving"
          action={changeNextInvoiceAction}
          fields={[
            {
              name: 'next',
              label: 'Next number',
              kind: 'number',
              inputMode: 'numeric',
              defaultValue: String(next),
              hint: `Digits only, ${next} or higher. The next invoice will be ${prefix}/${counter.year}/ followed by this number.`,
            },
          ]}
        >
          <p>Use this if invoices were issued elsewhere earlier in the financial year. A number already used cannot be used again.</p>
        </ConfirmDialog>
      ) : null}
    </AdminSection>
  )
}
