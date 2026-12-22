'use client'

import { useEffect, useRef, type ComponentProps } from 'react'

/*
 * A filter's controls, always at the value in the address: once a link beside the filters has changed the
 * view ("To pack", "Clear filters"), what a control held gives way to it. By itself a field keeps what was
 * typed when only its `defaultValue` changes, and a choice always, so the list would no longer be what its
 * filters say.
 */

function useAddressValue<T extends HTMLInputElement | HTMLSelectElement>(value: string) {
  const control = useRef<T>(null)
  const shown = useRef(value)
  useEffect(() => {
    if (!control.current || shown.current === value) return
    shown.current = value
    control.current.value = value
  }, [value])
  return control
}

export function FilterInput({ defaultValue = '', ...props }: Omit<ComponentProps<'input'>, 'ref' | 'defaultValue'> & { defaultValue?: string }) {
  return <input {...props} ref={useAddressValue<HTMLInputElement>(defaultValue)} defaultValue={defaultValue} />
}

export function FilterChoice({ defaultValue = '', ...props }: Omit<ComponentProps<'select'>, 'ref' | 'defaultValue'> & { defaultValue?: string }) {
  return <select {...props} ref={useAddressValue<HTMLSelectElement>(defaultValue)} defaultValue={defaultValue} />
}
