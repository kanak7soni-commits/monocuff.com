import { useState } from 'react'

/**
 * A dialog's hidden fields, with what the page showed (`seen`, `seenParcel`…) kept as the dialog was
 * opened, like the values its fields began with: the page behind may be read again meanwhile, and what
 * it shows then was never read here.
 */
export function useHiddenAsOpened(hidden: Record<string, string>): [name: string, value: string][] {
  const [seen] = useState(() => Object.fromEntries(Object.entries(hidden).filter(([name]) => name.startsWith('seen'))))
  return Object.entries({ ...hidden, ...seen })
}
