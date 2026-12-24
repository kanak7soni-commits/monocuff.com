import type { ComponentPropsWithRef } from 'react'
import { ParsedInput } from './ParsedInput'
import styles from './TextInput.module.css'
import { isParsed } from './unread'
import { WordsInput } from './WordsInput'

export type TextInputProps = Omit<ComponentPropsWithRef<'input'>, 'prefix'> & {
  /** A fixed prefix inside the field, such as "+91" for a mobile number. It is announced with the field. */
  prefix?: string
}

/** Words, as against a number, a code or an address, which says so by its `type` or `inputMode`, or by having no spelling or capitals of its own. */
const holdsWords = ({ type, inputMode, spellCheck, autoCapitalize }: TextInputProps) => type === 'text' && !inputMode && spellCheck !== false && !autoCapitalize

/**
 * A 48 px text field: pencil border, poplin fill, red border when `aria-invalid`.
 * Safe to use from Server and Client Components. Pair it with `Field` for the label, hint and error.
 * Words longer than `maxLength` are taken whole and the field says how many characters are too many
 * (./WordsInput.tsx); a code or an address is held to it by the browser. A date, a time or a number that is not finished
 * says so (./ParsedInput.tsx).
 */
export function TextInput({ prefix, className, type = 'text', ...props }: TextInputProps) {
  if (!prefix) {
    const own = { type, ...props, className: className ? `${styles.input} ${className}` : styles.input }
    if (isParsed(type)) return <ParsedInput {...own} />
    return own.maxLength && holdsWords(own) ? <WordsInput {...own} /> : <input {...own} />
  }

  const prefixId = props.id ? `${props.id}-prefix` : undefined
  const describedBy = [prefixId, props['aria-describedby']].filter(Boolean).join(' ') || undefined
  return (
    <span className={className ? `${styles.group} ${className}` : styles.group} data-disabled={props.disabled || undefined}>
      <span id={prefixId} className={styles.prefix}>
        {prefix}
      </span>
      <input type={type} {...props} aria-describedby={describedBy} className={styles.bare} />
    </span>
  )
}
