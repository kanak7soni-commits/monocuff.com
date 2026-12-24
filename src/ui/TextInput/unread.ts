/** What a field asks for whose value the browser works out from what is typed. */
const ASKS: Partial<Record<string, string>> = {
  date: 'Enter a valid date in full, or leave the field blank.',
  'datetime-local': 'Enter a valid date and time in full, or leave the field blank.',
  time: 'Enter the time in full, for example 10:00 am, or leave the field blank.',
  number: 'Enter a number.',
}

export const isParsed = (type: string | undefined) => type !== undefined && type in ASKS

/**
 * The problem with a date, a time or a number that the browser cannot read: a date without its time or
 * its year, a time without am or pm, a day there is not. It gives such a field as blank, as if nothing had been typed.
 */
export function unreadProblem({ type, value, validity }: HTMLInputElement): string | null {
  if (validity.badInput) return ASKS[type] ?? null
  // "27" is the year 27.
  return type.startsWith('date') && value && value < '1900' ? 'Enter the year in full, for example 2027.' : null
}

/** The fields of a form that hold something the browser cannot read. Each is told, and says it beside itself (./ParsedInput.tsx). */
export function unreadFields(form: HTMLFormElement): HTMLInputElement[] {
  const unread = [...form.elements].filter((field): field is HTMLInputElement => field instanceof HTMLInputElement && unreadProblem(field) !== null)
  for (const field of unread) field.dispatchEvent(new Event('invalid', { cancelable: true }))
  return unread
}
