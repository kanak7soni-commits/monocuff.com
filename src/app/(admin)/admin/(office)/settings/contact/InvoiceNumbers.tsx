import { changeNextInvoiceAction } from '@/app/actions/admin/invoices'
import { documentNumber } from '@/lib/invoice'
import type { InvoiceCounter } from '@/server/invoices'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'

/** The next invoice number and, for owners, the way to change it: apart from the form, as it is used up with every order packed. */
export function InvoiceNumbers({ prefix, counter, canEdit }: { prefix: string; counter: InvoiceCounter; canEdit: boolean }) {
  const next = counter.last + 1
  const number = documentNumber(prefix, counter.year, next)
  return (
    <AdminSection
      id="next-invoice-number"
      title="Next invoice number"
      description={`The next invoice will be ${number}. Invoices are numbered in order, starting again from 1 on 1 April each year. Credit notes for refunds have a series of their own.`}
    >
      {canEdit ? (
        <ConfirmDialog
          trigger={{ label: 'Change the next number', variant: 'secondary' }}
          title="Change the next invoice number"
          confirmLabel="Save the next number"
          pendingLabel="Saving"
          action={changeNextInvoiceAction}
          hidden={{ seen: String(next), seenYear: counter.year }}
          fields={[
            {
              name: 'next',
              label: 'Next number',
              kind: 'number',
              inputMode: 'numeric',
              defaultValue: String(next),
              hint: `Digits only, ${counter.used + 1} or higher. The next invoice will be ${number.replace(/\d+$/, '')} followed by this number.`,
            },
          ]}
        >
          <p>Use this if invoices were issued elsewhere earlier in the financial year. A number already used cannot be used again. A number entered by mistake can be corrected until an invoice is issued with it.</p>
        </ConfirmDialog>
      ) : null}
    </AdminSection>
  )
}
