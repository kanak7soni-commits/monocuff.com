'use client'

import { useMemo, useState, type FormEvent } from 'react'
import { restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { checkCopy } from '@/lib/site/copy-checks'
import { menusFields } from '@/lib/site/copy-fields'
import { errorsAfterReorder, errorsUnder, rowsMoved } from '@/lib/site/edit'
import { withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import type { MenusSettings, SiteNavItem } from '@/lib/site/settings'
import type { HistoryRow } from '@/lib/site/versions'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { FactsMenu, hintWithReading, onTheShop } from '@/ui/admin/FactsMenu'
import { LinkField } from '@/ui/admin/LinkField'
import { RepeatList } from '@/ui/admin/RepeatList'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import styles from './menus.module.css'

const FORM = 'menus-form'
/** Said once per section rather than under every link's address. */
const ADDRESSES =
  'Each address is a page of this site, such as /help/returns, or a full address starting https://, tel: or mailto:. An address written as a fact, such as the WhatsApp address, follows Settings, Contact and legal, and says under it what it is now.'
const KEY = 'settings.menus'

type Link = { label: string; href: string }
type Column = MenusSettings['footer']['columns'][number]

export interface MenusEditorProps {
  value: MenusSettings
  version: number
  state: string
  facts: readonly FactOption[]
  paths: readonly string[]
  history: readonly HistoryRow[]
  /** Why this person cannot change it (assistants), or null. */
  readOnly: string | null
  /** The side that is off, if one is: its menu stays editable, and customers do not see it (spec/SIDES.md §20.7). */
  closedSide?: 'women' | 'men' | null
  /** Popular searches that find nothing in the shop as it is: not offered (§4.6). */
  notOffered?: readonly string[]
}

/** What staff call each part of the form, for the house-style notes ("Women menu, link 3: words"). */
function labelFor(path: string): string {
  const parts = path.split('.')
  const n = (i: number) => Number(parts[i]) + 1
  const what = parts.at(-1) === 'href' ? 'address' : parts.at(-1) === 'label' ? 'words' : ''
  if (parts[0] === 'nav') return `${parts[1] === 'men' ? 'Men' : 'Women'} menu, link ${n(2)}${what ? `: ${what}` : ''}`
  if (parts[0] === 'services') return `Services column, link ${n(1)}${what ? `: ${what}` : ''}`
  if (parts[0] === 'menuLinks') return `Phone menu, link ${n(1)}${what ? `: ${what}` : ''}`
  if (parts[0] === 'popularSearches') return `Popular search ${n(1)}`
  if (path === 'footer.newsletter.title') return 'Newsletter’s name'
  if (path === 'footer.newsletter.text') return 'Line about the newsletter'
  if (path === 'footer.acceptedPaymentsSentence') return 'Sentence about payment'
  if (path === 'footer.regionLine') return 'Region line'
  if (parts[0] === 'footer' && parts[1] === 'columns') return parts[3] === 'links' ? `Footer column ${n(2)}, link ${n(4)}${what ? `: ${what}` : ''}` : `Footer column ${n(2)}: heading`
  return path
}

/**
 * Site, Menus and footer: the Women and Men navigation (with the Sale colour and the order), the
 * services column of the desktop menu, the phone menu's links, popular searches, and the footer's
 * newsletter, columns, payment marks and lines. Every link is checked as it is typed (LinkField) and
 * again on saving; words may hold facts ({{name}}). Saved as a whole with saveDocumentAction, on the
 * shop at once (the header's navigation and its placeholder included).
 */
export function MenusEditor({ value: stored, version, state, facts, paths, history, readOnly, closedSide = null, notOffered = [] }: MenusEditorProps) {
  const doc = useDocumentState(stored, version)
  const { value, setValue } = doc
  const form = useAdminForm<SiteResult>(saveDocumentAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
    },
  })
  const failed = form.result && !form.result.ok ? form.result : null
  // The server's problems, kept beside their rows while rows move; until one moves, the form's own
  // (a field changed since the refusal drops its problem at once).
  const [shifted, setShifted] = useState<{ from: unknown; errors: Record<string, string> }>({ from: null, errors: {} })
  const errors = shifted.from === form.result ? shifted.errors : form.errors
  const reordered = (prefix: string, order: number[]) => {
    if (rowsMoved(order)) setShifted({ from: form.result, errors: errorsAfterReorder(errors, prefix, order) })
  }

  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const notes = useMemo(() => checkCopy(menusFields(value), { facts: values }).notes, [value, values])
  const update = (next: (current: MenusSettings) => MenusSettings) => setValue(next)
  const disabled = Boolean(readOnly)

  const navList = (side: 'women' | 'men') => (
    <RepeatList<SiteNavItem>
      legend={side === 'women' ? 'Women menu' : 'Men menu'}
      hint={`${side === closedSide ? 'Off: customers do not see this. ' : ''}The row under the header on computers, and the ${side === 'women' ? 'Women' : 'Men'} list of the phone menu (Journal is left out there). Up to 12 links, each up to 32 characters.`}
      items={value.nav[side]}
      onChange={(items, order) => {
        update((v) => ({ ...v, nav: { ...v.nav, [side]: items } }))
        reordered(`nav.${side}`, order)
      }}
      itemLabel={(item, i) => item.label || `Link ${i + 1}`}
      newItem={() => ({ label: '', href: '' })}
      addLabel="Add a link"
      min={1}
      max={12}
      error={errors[`nav.${side}`]}
      render={(item, i, change) => (
        <div className={styles.row}>
          <LinkField
            legend={`Link ${i + 1}`}
            name={`nav.${side}.${i}`}
            value={item}
            onChange={(link) => change({ ...item, ...link })}
            paths={paths}
            facts={facts}
            labelMax={32}
            addressHint={null}
            errors={{ label: errors[`nav.${side}.${i}.label`], href: errors[`nav.${side}.${i}.href`] }}
          />
          <Checkbox
            label="Show in the sale colour"
            checked={item.emphasis === 'sale'}
            disabled={disabled}
            onChange={(event) => change(event.currentTarget.checked ? { ...item, emphasis: 'sale' } : { label: item.label, href: item.href })}
          />
        </div>
      )}
    />
  )

  const linkList = (path: 'services' | 'menuLinks', legend: string, hint: string, max: number, labelMax: number) => (
    <RepeatList<Link>
      legend={legend}
      hint={hint}
      items={value[path]}
      onChange={(items, order) => {
        update((v) => ({ ...v, [path]: items }))
        reordered(path, order)
      }}
      itemLabel={(item, i) => withFacts(item.label, values) || `Link ${i + 1}`}
      newItem={() => ({ label: '', href: '' })}
      addLabel="Add a link"
      min={1}
      max={max}
      error={errors[path]}
      render={(item, i, change) => (
        <LinkField
          legend={`Link ${i + 1}`}
          name={`${path}.${i}`}
          value={item}
          onChange={change}
          paths={paths}
          facts={facts}
          labelMax={labelMax}
          addressHint={null}
          errors={{ label: errors[`${path}.${i}.label`], href: errors[`${path}.${i}.href`] }}
        />
      )}
    />
  )

  return (
    <>
      <form
        id={FORM}
        onSubmit={(event: FormEvent<HTMLFormElement>) => form.onSubmit(event)}
        noValidate
        className={styles.form}
      >
        <input type="hidden" name="key" value={KEY} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(value)} />
        <fieldset disabled={disabled} className={styles.fieldset}>
          <legend className="visually-hidden">Menus and footer</legend>

          <section aria-labelledby="menus-nav" className={styles.section}>
            <h2 id="menus-nav" className={styles.title}>
              Navigation
            </h2>
            <p className={styles.text}>
              The order here is the order on the shop. Links to a collection show its number of items in the phone menu. {ADDRESSES}
            </p>
            <div className={styles.columns}>
              {navList('women')}
              {navList('men')}
            </div>
          </section>

          <section aria-labelledby="menus-services" className={styles.section}>
            <h2 id="menus-services" className={styles.title}>
              Services and the phone menu
            </h2>
            <p className={styles.text}>{ADDRESSES}</p>
            {linkList('services', 'Services column', 'The last column of each desktop menu panel. Up to 6 links.', 6, 60)}
            {linkList('menuLinks', 'Phone menu links', 'Under the categories in the phone menu, after Sign in, Wishlist and Track an order. Up to 10 links.', 10, 48)}
          </section>

          <section aria-labelledby="menus-search" className={styles.section}>
            <h2 id="menus-search" className={styles.title}>
              Popular searches
            </h2>
            <RepeatList<{ label: string; query: string }>
              legend="Popular searches"
              hint="Offered in the search dialog before anything is typed, and when a search finds nothing. Gift cards always follows them. Up to 8."
              items={value.popularSearches}
              onChange={(items, order) => {
                update((v) => ({ ...v, popularSearches: items }))
                reordered('popularSearches', order)
              }}
              itemLabel={(item, i) => item.label || `Search ${i + 1}`}
              newItem={() => ({ label: '', query: '' })}
              addLabel="Add a search"
              max={8}
              empty="No searches are offered."
              error={errors.popularSearches}
              render={(item, i, change) => (
                <div className={styles.pair}>
                  <Field id={`search-${i}-label`} label="Shown as" hint="Up to 32 characters." error={errors[`popularSearches.${i}.label`]}>
                    {(p) => <TextInput {...p} name={`popularSearches.${i}.label`} value={item.label} maxLength={32} onChange={(e) => change({ ...item, label: e.target.value })} />}
                  </Field>
                  <Field
                    id={`search-${i}-query`}
                    label="Words searched for"
                    hint={notOffered.includes(item.query.trim()) ? 'Not offered at present: it finds nothing in the shop as it is. Up to 40 characters.' : 'Up to 40 characters.'}
                    error={errors[`popularSearches.${i}.query`]}
                  >
                    {(p) => <TextInput {...p} name={`popularSearches.${i}.query`} value={item.query} maxLength={40} onChange={(e) => change({ ...item, query: e.target.value })} />}
                  </Field>
                </div>
              )}
            />
          </section>

          <section aria-labelledby="menus-footer" className={styles.section}>
            <h2 id="menus-footer" className={styles.title}>
              Footer
            </h2>
            <div className={styles.pair}>
              <div className={styles.group}>
                <Field id="footer-newsletter-title" label="Newsletter’s name" hint="Its heading in the footer, and the sign-up at checkout and in accounts. Up to 48 characters." error={errors['footer.newsletter.title']}>
                  {(p) => (
                    <TextInput
                      {...p}
                      name="footer.newsletter.title"
                      value={value.footer.newsletter.title}
                      maxLength={48}
                      onChange={(e) => update((v) => ({ ...v, footer: { ...v.footer, newsletter: { ...v.footer.newsletter, title: e.target.value } } }))}
                    />
                  )}
                </Field>
              </div>
              <div className={styles.group}>
                <Field id="footer-newsletter-text" label="Line about the newsletter" hint={hintWithReading('Up to 120 characters.', onTheShop(value.footer.newsletter.text, values))} error={errors['footer.newsletter.text']}>
                  {(p) => (
                    <TextInput
                      {...p}
                      name="footer.newsletter.text"
                      value={value.footer.newsletter.text}
                      maxLength={120}
                      onChange={(e) => update((v) => ({ ...v, footer: { ...v.footer, newsletter: { ...v.footer.newsletter, text: e.target.value } } }))}
                    />
                  )}
                </Field>
                {readOnly ? null : <FactsMenu facts={facts} target="footer-newsletter-text" />}
              </div>
            </div>

            <RepeatList<Column>
              legend="Footer columns"
              hint={`Columns of links side by side on tablets and computers; on phones each opens from its heading. Up to 4 columns of 10 links. ${ADDRESSES}`}
              items={value.footer.columns}
              onChange={(items, order) => {
                update((v) => ({ ...v, footer: { ...v.footer, columns: items } }))
                reordered('footer.columns', order)
              }}
              itemLabel={(column, c) => column.title || `Column ${c + 1}`}
              newItem={() => ({ title: '', links: [{ label: '', href: '' }] })}
              addLabel="Add a column"
              min={1}
              max={4}
              error={errors['footer.columns']}
              render={(column, c, change) => {
                const under = errorsUnder(errors, `footer.columns.${c}`)
                return (
                  <div className={styles.column}>
                    <Field id={`footer-column-${c}-title`} label="Heading" hint="Up to 32 characters." error={under.title}>
                      {(p) => <TextInput {...p} name={`footer.columns.${c}.title`} value={column.title} maxLength={32} onChange={(e) => change({ ...column, title: e.target.value })} />}
                    </Field>
                    <RepeatList<Link>
                      legend={`Links under ${column.title || `column ${c + 1}`}`}
                      items={column.links}
                      onChange={(links, order) => {
                        change({ ...column, links })
                        reordered(`footer.columns.${c}.links`, order)
                      }}
                      itemLabel={(link, i) => withFacts(link.label, values) || `Link ${i + 1}`}
                      newItem={() => ({ label: '', href: '' })}
                      addLabel="Add a link"
                      min={1}
                      max={10}
                      error={under.links}
                      render={(link, i, changeLink) => (
                        <LinkField
                          legend={`Link ${i + 1}`}
                          name={`footer.columns.${c}.links.${i}`}
                          value={link}
                          onChange={changeLink}
                          paths={paths}
                          facts={facts}
                          labelMax={48}
                          addressHint={null}
                          errors={{ label: under[`links.${i}.label`], href: under[`links.${i}.href`] }}
                        />
                      )}
                    />
                  </div>
                )
              }}
            />

            <RepeatList<string>
              legend="Payment marks"
              hint="The small marks at the foot of the footer, in order. Up to 10, each up to 20 characters."
              items={value.footer.acceptedPayments}
              onChange={(items, order) => {
                update((v) => ({ ...v, footer: { ...v.footer, acceptedPayments: items } }))
                reordered('footer.acceptedPayments', order)
              }}
              itemLabel={(mark, i) => mark || `Mark ${i + 1}`}
              newItem={() => ''}
              addLabel="Add a mark"
              max={10}
              error={errors['footer.acceptedPayments']}
              render={(mark, i, change) => (
                <Field id={`footer-payment-${i}`} label={`Mark ${i + 1}`} error={errors[`footer.acceptedPayments.${i}`]}>
                  {(p) => <TextInput {...p} name={`footer.acceptedPayments.${i}`} value={mark} maxLength={20} onChange={(e) => change(e.target.value)} />}
                </Field>
              )}
            />

            <div className={styles.group}>
              <Field
                id="footer-payments-sentence"
                label="Sentence about payment"
                hint="Read out in place of the marks, and shown on phones. Name every mark. Up to 160 characters."
                error={errors['footer.acceptedPaymentsSentence']}
              >
                {(p) => (
                  <TextInput
                    {...p}
                    name="footer.acceptedPaymentsSentence"
                    value={value.footer.acceptedPaymentsSentence}
                    maxLength={160}
                    onChange={(e) => update((v) => ({ ...v, footer: { ...v.footer, acceptedPaymentsSentence: e.target.value } }))}
                  />
                )}
              </Field>
            </div>
            <div className={styles.group}>
              <Field id="footer-region" label="Region line" hint={hintWithReading('In the footer and the phone menu. Up to 100 characters.', onTheShop(value.footer.regionLine, values))} error={errors['footer.regionLine']}>
                {(p) => (
                  <TextInput
                    {...p}
                    name="footer.regionLine"
                    value={value.footer.regionLine}
                    maxLength={100}
                    onChange={(e) => update((v) => ({ ...v, footer: { ...v.footer, regionLine: e.target.value } }))}
                  />
                )}
              </Field>
            </div>
          </section>
        </fieldset>

        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={labelFor} />
      </form>

      <DraftBar form={FORM} version={doc.version} state={state} drafts={false} pending={form.pending} readOnly={readOnly} />

      <div className={styles.history}>
        <VersionHistory
          versions={history}
          outcome="It goes on the shop at once: the header, the phone menu, search and the footer."
          restore={
            readOnly
              ? undefined
              : {
                  action: restoreDocumentAction,
                  hidden: { key: KEY, version: String(doc.version) },
                  onRestored: (result) => {
                    if (result.value && result.version) doc.replace(result.value as MenusSettings, result.version)
                  },
                }
          }
        />
      </div>
    </>
  )
}
