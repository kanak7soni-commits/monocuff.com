/**
 * What a dialog is about: its title and the hidden fields that say what it changes. What was typed for one order is
 * never offered for another by a dialog that serves both. What the page showed (`seen…`) may have changed since.
 */
export const subjectOf = (title: string, hidden: Record<string, string>): string =>
  JSON.stringify([title, Object.entries(hidden).filter(([name]) => !name.startsWith('seen'))])
