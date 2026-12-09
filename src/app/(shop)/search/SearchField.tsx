'use client'

import { useEffect, useRef, type InputHTMLAttributes } from 'react'

/**
 * The results page's search field. It is uncontrolled, so words typed before the page is
 * interactive are kept, but it follows the address: after a popular search, a category link or
 * the back button, it shows the query the results are for, without losing focus.
 */
export function SearchField({ query, ...props }: { query: string } & Omit<InputHTMLAttributes<HTMLInputElement>, 'defaultValue' | 'value'>) {
  const ref = useRef<HTMLInputElement>(null)
  const shown = useRef(query)
  useEffect(() => {
    // Only a new query changes the field; the first render leaves whatever was typed.
    if (shown.current === query) return
    shown.current = query
    if (ref.current && ref.current.value !== query) ref.current.value = query
  }, [query])
  return <input ref={ref} defaultValue={query} {...props} />
}
