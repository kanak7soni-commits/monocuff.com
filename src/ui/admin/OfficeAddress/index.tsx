'use client'

import { useEffect, useRef } from 'react'
import type { PinCheckResult } from '@/app/actions/checkout'
import { AddressFields, usePinLookup, type AddressValue } from '@/app/(checkout)/checkout/AddressFields'
import { placeFor } from '@/lib/pin-code'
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
  // The address as it stands, for an answer that comes later; none once the fields have made way for those of a customer found.
  const latest = useRef<AddressValue | null>(value)
  useEffect(() => {
    latest.current = value
    return () => {
      latest.current = null
    }
  }, [value])

  async function typed(pin: string) {
    const before = value
    onChange({ pin })
    if (pin.length < 6) {
      lookup.clear()
      onPlace?.(null)
      return
    }
    const found = await lookup.check(pin)
    if (!latest.current) return
    if (found) {
      onChange(placeFor(found, before, latest.current))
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
