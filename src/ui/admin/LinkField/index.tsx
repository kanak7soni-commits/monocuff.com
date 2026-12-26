'use client'

import { useId, useMemo, useRef, useState } from 'react'
import { offeredIn, type FactOption, type FactValues } from '@/lib/site/facts'
import { addressProblem, choiceName, choicesMatching, PAGES_ONLY, type LinkChoice } from '@/lib/site/links'
import { addressReading, hintWithReading, onTheShop } from '@/ui/admin/FactsMenu'
import { Drawer } from '@/ui/Drawer'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { TextInput } from '@/ui/TextInput'
import styles from './LinkField.module.css'

export { addressProblem }

export interface LinkValue {
  label: string
  href: string
}

export interface LinkFieldProps {
  /** What the link is, as the group's name: "Link", "Button", "Sale". */
  legend: string
  /** It may be left out: "(optional)" follows its name, and the list offers No link. */
  optional?: boolean
  /** The path the server names a problem by (`${name}.label`, `${name}.href`), so that focus moves to it. */
  name?: string
  value: LinkValue
  onChange: (next: LinkValue) => void
  /** Everything a link can open, by name and group (editorContext().linkChoices), for the list and the check. */
  linkChoices: readonly LinkChoice[]
  /** The server's problems with each part. */
  errors?: { label?: string; href?: string }
  /** The words' limit (32 for the announcement's link, 60 for a button). */
  labelMax?: number
  /** A line under the words ("Say where it goes: Shop Oxford shirts"). */
  labelHint?: string
  /** Only the address (a link whose words are fixed elsewhere). */
  addressOnly?: boolean
  /** Only a page of the shop, or a heading on one (where an old address leads): no website, telephone number or email address. */
  pagesOnly?: boolean
  /**
   * The facts with their values now (editorContext().facts): words or an address holding a fact
   * ("About {{name}}", "{{whatsappHref}}") then say under them what the shop shows ("On the shop:
   * About Stitchford", "WhatsApp link address: https://wa.me/…").
   */
  facts?: readonly FactOption[]
}

/** The way to type an address, beside the list: any address, or with `pagesOnly` a heading on a page of the shop. */
const OTHER = {
  any: {
    name: 'Another address',
    what: 'A website, telephone number or email address',
    hint: 'A full address starting https://, tel: or mailto:, or a page of the shop with its heading link, such as /help/returns#refunds.',
    none: 'Nothing found. Try another word, or use Another address.',
  },
  page: {
    name: 'A heading on a page',
    what: 'The address of the page with its heading link',
    hint: 'A page of the shop with its heading link, such as /help/returns#refunds.',
    none: 'Nothing found. Try another word.',
  },
}

const OFF_HINTS: Record<NonNullable<LinkChoice['off']>, string> = {
  hidden: 'Hidden from the shop. The link does not open until it is shown again.',
  unpublished: 'Not published yet. The link does not open until it is.',
  missing: 'There is no page at this address. The link does not open until there is one.',
  old: 'This is an old address. The link still opens the page.',
}

/** How many of a group the list draws; a search finds the others. */
const SHOWN = 40

/**
 * A link: its words, and what it opens, chosen by name from a list of the site's pages, collections,
 * products, fabrics and stories with a search box (what is off the shop is marked), or typed as
 * another address (a website, a telephone number, an email address, a heading on a page; with
 * `pagesOnly`, a heading on a page alone). A site address with no page, or an address the shop cannot open, is said at once; the server's own check,
 * on saving, wins.
 */
export function LinkField({ legend, optional = false, name, value, onChange, linkChoices, errors, labelMax = 60, labelHint, addressOnly = false, pagesOnly = false, facts }: LinkFieldProps) {
  const id = useId()
  const href = value.href.trim()
  const chosen = linkChoices.find((choice) => choice.href === href)
  // Another address: asked for in the list, or one the list does not hold.
  const [other, setOther] = useState(false)
  const typing = other || Boolean(href && !chosen)
  const [checked, setChecked] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const addressNext = useRef(false)
  const hrefProblem = errors?.href ?? checked ?? undefined
  const values = facts ? (Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues) : null
  const labelReading = facts && values ? onTheShop(value.label, values, offeredIn(facts)) : null
  const hrefReading = facts ? addressReading(value.href, facts) : null
  const another = pagesOnly ? OTHER.page : OTHER.any
  const problemWith = (typed: string) => (pagesOnly && typed.trim() && !typed.trim().startsWith('/') ? PAGES_ONLY : addressProblem(typed, linkChoices))

  /** The link chosen, or none. */
  function choose(choice: LinkChoice | null) {
    setOther(false)
    setChecked(null)
    setOpen(false)
    // A link without words yet takes the name of what it opens.
    onChange(choice ? { label: value.label.trim() || addressOnly ? value.label : choice.name, href: choice.href } : { label: '', href: '' })
    // The form drops a problem once its field changes; a button does not say so by itself.
    buttonRef.current?.dispatchEvent(new Event('change', { bubbles: true }))
  }

  function typeAnother() {
    setOther(true)
    setOpen(false)
    if (chosen) onChange({ ...value, href: '' })
    addressNext.current = true
  }

  /** The list has closed and handed focus back to the button: on to the address, when one is to be typed. */
  function listClosed() {
    if (addressNext.current) document.getElementById(`${id}-href`)?.focus()
    addressNext.current = false
  }

  return (
    <fieldset className={styles.link}>
      <legend className={styles.legend}>
        {legend}
        {optional ? ' (optional)' : ''}
      </legend>
      <div className={addressOnly ? undefined : styles.pair}>
        {addressOnly ? null : (
          <Field id={`${id}-label`} label="Link text" hint={hintWithReading(labelHint, labelReading)} error={errors?.label}>
            {(p) => <TextInput {...p} name={name ? `${name}.label` : undefined} value={value.label} maxLength={labelMax} onChange={(e) => onChange({ ...value, label: e.target.value })} />}
          </Field>
        )}
        <div className={styles.opens}>
          <Field id={`${id}-choose`} label="Link to" error={typing ? undefined : hrefProblem} hint={typing ? undefined : chosen ? hintWithReading(chosen.href, chosen.off ? OFF_HINTS[chosen.off] : null) : undefined}>
            {(p) => (
              <button
                {...p}
                ref={buttonRef}
                type="button"
                name={!typing && name ? `${name}.href` : undefined}
                className={styles.choose}
                aria-haspopup="dialog"
                aria-labelledby={`${id}-choose-name ${id}-choose`}
                onClick={() => setOpen(true)}
              >
                <span id={`${id}-choose-name`} className="visually-hidden">
                  Link to
                </span>
                <span className={typing || chosen ? styles.chosen : styles.empty}>{typing ? another.name : chosen ? choiceName(chosen) : optional ? 'No link' : 'Choose a page'}</span>
                <Icon name="chevron-down" size={16} />
              </button>
            )}
          </Field>
          {typing ? (
            <Field id={`${id}-href`} label="Link address" hint={hintWithReading(another.hint, hrefReading)} error={hrefProblem}>
              {(p) => (
                <TextInput
                  {...p}
                  name={name ? `${name}.href` : undefined}
                  value={value.href}
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(e) => {
                    setOther(true)
                    onChange({ ...value, href: e.target.value })
                    if (checked) setChecked(problemWith(e.target.value))
                  }}
                  onBlur={(e) => setChecked(problemWith(e.target.value))}
                />
              )}
            </Field>
          ) : null}
        </div>
      </div>
      <LinkList open={open} onClose={() => setOpen(false)} onClosed={listClosed} choices={linkChoices} current={typing ? null : href} onChoose={choose} onOther={typeAnother} other={another} optional={optional} />
    </fieldset>
  )
}

interface LinkListProps {
  open: boolean
  onClose: () => void
  onClosed: () => void
  choices: readonly LinkChoice[]
  current: string | null
  onChoose: (choice: LinkChoice | null) => void
  onOther: () => void
  other: (typeof OTHER)['any']
  optional: boolean
}

/** The list a link is chosen from: grouped, searched by name or address, with the way to type an address first. */
function LinkList({ open, onClose, onClosed, choices, current, onChoose, onOther, other, optional }: LinkListProps) {
  const id = useId()
  const [q, setQ] = useState('')
  const groups = useMemo(() => (open ? choicesMatching(choices, q) : []), [open, choices, q])
  const close = () => {
    setQ('')
    onClose()
  }
  return (
    <Drawer open={open} onClose={close} onClosed={onClosed} title="Link to" side="bottom" width={560}>
      {/* The list may open inside a small form of its own (Add link), which must not take its keys. */}
      <div onKeyDown={(e) => e.stopPropagation()}>
        <div className={styles.search}>
          <label htmlFor={`${id}-q`} className={styles.searchLabel}>
            Find a page, collection, product, fabric or story
          </label>
          <TextInput
            id={`${id}-q`}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault()
            }}
            autoComplete="off"
          />
        </div>
        <ul className={styles.list}>
          {optional ? (
            <li>
              <button
                type="button"
                className={styles.choice}
                aria-current={current === '' ? 'true' : undefined}
                onClick={() => {
                  setQ('')
                  onChoose(null)
                }}
              >
                <span className={styles.choiceName}>No link</span>
              </button>
            </li>
          ) : null}
          <li>
            <button
              type="button"
              className={styles.choice}
              onClick={() => {
                setQ('')
                onOther()
              }}
            >
              <span className={styles.choiceName}>{other.name}</span>
              <span className={styles.choiceHref}>{other.what}</span>
            </button>
          </li>
        </ul>
        {groups.map(({ group, choices: inGroup }) => (
          <section key={group} className={styles.group} aria-labelledby={`${id}-${group}`}>
            <h3 id={`${id}-${group}`} className={styles.groupTitle}>
              {group}
            </h3>
            <ul className={styles.list}>
              {inGroup.slice(0, SHOWN).map((choice) => (
                <li key={choice.href}>
                  <button
                    type="button"
                    className={styles.choice}
                    aria-current={choice.href === current ? 'true' : undefined}
                    onClick={() => {
                      setQ('')
                      onChoose(choice)
                    }}
                  >
                    <span className={styles.choiceName}>{choiceName(choice)}</span>
                    <span className={styles.choiceHref}>{choice.href}</span>
                  </button>
                </li>
              ))}
            </ul>
            {inGroup.length > SHOWN ? <p className={styles.more}>{inGroup.length - SHOWN} more. Search to find them.</p> : null}
          </section>
        ))}
        <p className={styles.none} role="status">
          {open && !groups.length ? other.none : ''}
        </p>
      </div>
    </Drawer>
  )
}
