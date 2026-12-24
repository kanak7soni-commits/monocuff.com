/**
 * What a dialog is about: its title, what it changes, what the page shows of it (`seen…`) and what its fields begin
 * with. Words typed for one order are never offered for another by a dialog that serves both, nor for an order that has
 * changed since: the step would be refused, as made on what the page showed before.
 */
export const subjectOf = (title: string, hidden: Record<string, string>, fields: readonly { name: string; defaultValue?: string }[] = []): string =>
  JSON.stringify([title, hidden, fields.map(({ name, defaultValue }) => [name, defaultValue])])
