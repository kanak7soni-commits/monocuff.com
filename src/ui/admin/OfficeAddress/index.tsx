'use client'

import type { PinCheckResult } from '@/app/actions/checkout'
import { AddressFields, usePinLookup, type AddressValue } from '@/app/(checkout)/checkout/AddressFields'
import { fieldsFilled } from '@/ui/admin/AdminForm'

export { EMPTY_ADDRESS, type AddressValue } from '@/app/(checkout)/checkout/AddressFields'

const FIELDS = ['fullName', 'pin', 'line1', 'line2', 'landmark', 'city', 'stateCode'] as const satisfies readonly (keyof AddressValue)[]

export interface OfficeAddressProps {
  idPrefix: string
  value: AddressValue
  onChange: (patch: Partial<AddressValue>) => void
  /** Each field's problem, by its name ("pin", "line1"). */
  errors: Record<string, string>
  /** What is known of the PIN code already filled in (a customer found, a first order); give the component a new `key` with it. */
  place?: PinCheckResult | null
  /** What the PIN code check found, once it answers (delivery dates and limits); null while the code is unknown. */
  onPlace?: (place: PinCheckResult | null) => void
}

/** A customer's address as staff type it: checkout's own fields, where the PIN code fills the city and state. */
export function OfficeAddress({ idPrefix, value, onChange, errors, place = null, onPlace }: OfficeAddressProps) {
  const lookup = usePinLookup(place)

  async function typed(pin: string) {
    onChange({ pin })
    if (pin.length < 6) {
      lookup.clear()
      onPlace?.(null)
      return
    }
    const found = await lookup.check(pin)
    if (found) {
      onChange({ city: found.city ?? '', stateCode: found.stateCode ?? '' })
      fieldsFilled((document.getElementById(`${idPrefix}-pin`) as HTMLInputElement | null)?.form, ['city', 'stateCode'])
    }
    onPlace?.(found)
  }

  return (
    <AddressFields
      office
      idPrefix={idPrefix}
      errorKey="address"
      value={value}
      onChange={onChange}
      onPinInput={typed}
      onPinBlur={() => {
        if (value.pin && value.pin.length < 6) lookup.incomplete(value.pin)
      }}
      lookup={lookup}
      errors={Object.fromEntries(FIELDS.flatMap((field) => (errors[field] ? [[`address.${field}`, errors[field]]] : [])))}
    />
  )
}
