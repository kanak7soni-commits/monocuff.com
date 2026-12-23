/** Whether a value is written as an Indian PIN code: six digits, the first never 0. */
export function isPinCode(value: string): boolean {
  return /^[1-9]\d{5}$/.test(value)
}
