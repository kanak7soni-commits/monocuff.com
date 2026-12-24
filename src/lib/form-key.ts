/** The name a form's key is sent under (src/server/once.ts). */
export const FORM_KEY = 'formKey'

/** Whether a field says what the page showed (who and what it was read with), or is the key: these move without the person filling anything in. */
export const isShown = (name: string): boolean => name === FORM_KEY || name === 'version' || /^(seen|expected|toPack)/.test(name)

/** A new key for a form, as a UUID. `crypto.randomUUID` is there only on a page with https, which a shop tried out on a local network has not. */
export function newFormKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')
}
