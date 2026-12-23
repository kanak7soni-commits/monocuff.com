/**
 * Words somebody types on one line of a form: a name, a line of an address. The shop repeats them in
 * messages to whatever address was typed with them, so they hold no line break and no link: nobody can
 * have the shop send another person a message, or a link, of their own. Pure.
 */

/** Characters that are not seen and that no script needs, and those that turn the direction of the words after them. The joiners of Indian scripts stay. */
const UNSEEN = /[\u00ad\u200b\u202a-\u202e\u2060-\u2069\ufeff]/g

/** Line breaks, tabs and every kind of space as single spaces, with nothing unseen between them. */
export const oneLine = (text: string): string => text.replace(UNSEEN, '').replace(/[\p{Cc}\p{Z}]+/gu, ' ').trim()

/** "https://…", "www.…", "name@example.in". */
const LINK = /:\/\/|(?<![\p{L}\p{N}])www\.|[^\s@]@[^\s@]+\.[^\s@]/iu

/** Whether typed words hold a web or email address. "Opp.Link Road" holds none: `inMessage` keeps it from becoming one. */
export const holdsLink = (text: string): boolean => LINK.test(text)

/** Typed words as a message repeats them: a space after every full stop between letters, so that no mail program makes a link of "example.com", and "Opp.Link Road" reads "Opp. Link Road". */
export const inMessage = (text: string): string => oneLine(text).replace(/(?<=[\p{L}\p{M}\p{N}])\.(?=\p{L})/gu, '. ')
