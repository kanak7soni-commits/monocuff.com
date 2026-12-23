/**
 * What a form was sent with, by the names of its fields. A line break is sent as two characters (\r\n) and
 * counted by its field as one, so it is one here: a text that its count says will fit is never refused as
 * too long. Pure.
 */

/** Every field, the last of a name used twice. */
export const formValues = (form: FormData): Record<string, FormDataEntryValue> =>
  Object.fromEntries([...form].map(([name, value]) => [name, typeof value === 'string' ? value.replaceAll('\r\n', '\n') : value]))

/** The text fields alone, the first of a name used twice. */
export const textFields = (form: FormData): Record<string, string> =>
  Object.fromEntries([...form].reverse().flatMap(([name, value]) => (typeof value === 'string' ? [[name, value.replaceAll('\r\n', '\n')]] : [])))
