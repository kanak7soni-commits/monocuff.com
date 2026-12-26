'use client'

import { useMemo, useState, type FormEvent } from 'react'
import { discardDocumentDraftAction, restoreDocumentAction, saveDocumentAction, unscheduleDocumentAction } from '@/app/actions/admin/site/documents'
import { menuInCategoryOrder } from '@/lib/site/catalogue'
import { checkCopy } from '@/lib/site/copy-checks'
import { menusFields } from '@/lib/site/copy-fields'
import { errorsAfterReorder, errorsUnder, rowsMoved } from '@/lib/site/edit'
import { offeredIn, withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import { menusSettingsSchema, type MenusSettings, type SiteMenuLink, type SiteNavItem, type SocialLink } from '@/lib/site/settings'
import { SOCIAL_SERVICES, socialName, type SocialService } from '@/lib/site/social'
import type { HistoryRow } from '@/lib/site/versions'
import type { LinkChoice } from '@/lib/site/links'
import type { SiteResult } from '@/server/admin/site/engine'
import type { PickedProduct } from '@/server/admin/site/products'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, intentOf, KeptWords, useDocumentState, type DraftIntent } from '@/ui/admin/DraftBar'
import { FactsMenu, hintWithReading, onTheShop } from '@/ui/admin/FactsMenu'
import { LinkField } from '@/ui/admin/LinkField'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { RepeatList } from '@/ui/admin/RepeatList'
import { ToFinish, useToFinish } from '@/ui/admin/ToFinish'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { Switch } from '@/ui/Switch'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { PanelFields, ShowsField } from './LinkOptions'
import styles from './menus.module.css'

const FORM = 'menus-form'
/** Said once per section rather than under every link's address. */
const ADDRESSES =
  'Link to a page of the shop, such as /help/returns, or enter a full address: https:// for a website, tel: for a telephone number or mailto: for an email address.'
const KEY = 'settings.menus'
const PREVIEW = '/admin/preview/menus'
const SERVICES = Object.keys(SOCIAL_SERVICES) as SocialService[]

type Column = MenusSettings['footer']['columns'][number]

export interface MenusEditorProps {
  value: MenusSettings
  version: number
  state: string
  hasDraft: boolean
  /** When the draft goes on the shop by itself (ISO), or null. */
  scheduledAt: string | null
  facts: readonly FactOption[]
  linkChoices: readonly LinkChoice[]
  history: readonly HistoryRow[]
  /** Why this person cannot change it (assistants), or null. */
  readOnly: string | null
  /** Whose unsaved words are kept (KeptWords): the staff member the page was drawn for. */
  staffId: string
  /** Popular searches that find nothing in the shop as it is: not offered (§4.6). */
  notOffered?: readonly string[]
  /** The categories' addresses ("/men/oxford-shirts"): their links open a panel until the owner chooses otherwise. */
  categoryPaths: readonly string[]
  /** The products chosen for the menu's panels, by address. */
  products: Record<string, PickedProduct>
}

/** "Link 3", or "Link 3 (hidden)": a row's name says when the shop does not show it. */
const rowName = (item: SiteMenuLink, i: number) => `Link ${i + 1}${item.show === 'hidden' ? ' (hidden)' : ''}`

/** What staff call each part of the form, for the points to check ("Menu, link 3, text"). */
function labelFor(path: string): string {
  const parts = path.split('.')
  const n = (i: number) => Number(parts[i]) + 1
  const what = parts.at(-1) === 'href' ? 'address' : parts.at(-1) === 'label' ? 'text' : ''
  if (parts[0] === 'nav' && parts[3] === 'panel') return `Menu, link ${n(2)}, panel`
  if (parts[0] === 'nav') return `Menu, link ${n(2)}${what ? `, ${what}` : ''}`
  if (parts[0] === 'menuLinks') return `Phone menu, link ${n(1)}${what ? `, ${what}` : ''}`
  if (parts[0] === 'popularSearches') return `Popular search ${n(1)}`
  if (path === 'footer.newsletter.title') return 'Newsletter heading'
  if (path === 'footer.newsletter.text') return 'Newsletter text'
  if (path === 'footer.acceptedPaymentsSentence') return 'Payment methods text'
  if (path === 'footer.regionLine') return 'Delivery and price note'
  if (parts[0] === 'footer' && parts[1] === 'columns') return parts[3] === 'links' ? `Footer column ${n(2)}, link ${n(4)}${what ? `, ${what}` : ''}` : `Footer column ${n(2)}, heading`
  return path
}

/**
 * Site, Menus and footer: the menu (the order, the Sale colour, where each link shows and the panel
 * it opens), the phone menu's links, the item counts, popular searches, the store's pages on social
 * media, and the footer's newsletter, columns, payment marks and lines. Every link is checked as it
 * is typed (LinkField) and again on publishing; words may hold facts ({{name}}). Kept as a draft with a
 * preview until it is published or its time comes (the header's navigation and its placeholder follow at once).
 */
export function MenusEditor({ value: stored, version, state, hasDraft, scheduledAt, facts, linkChoices, history, readOnly, staffId, notOffered = [], categoryPaths, products }: MenusEditorProps) {
  const doc = useDocumentState(stored, version)
  const { value, setValue: update } = doc
  const [intent, setIntent] = useState<DraftIntent | null>(null)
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
  const toFinish = useToFinish(menusSettingsSchema, value, { copy: menusFields, values, linkChoices })
  const disabled = Boolean(readOnly)

  // The links to categories in the order of Catalogue, Categories; the other links stay where they are.
  const [arranged, setArranged] = useState(0)
  const inOrder = menuInCategoryOrder(value.nav.men, categoryPaths)
  function arrangeByCategory() {
    const before = value.nav.men
    update((v) => ({ ...v, nav: { ...v.nav, men: [...menuInCategoryOrder(v.nav.men, categoryPaths)] } }))
    reordered('nav.men', inOrder.map((item) => before.indexOf(item)))
    setArranged((n) => n + 1)
    toast({ message: 'Menu links are in the categories’ order. Save to update the shop.' })
  }

  // The shop sells men only, so the menu is the men's (nav.men); the women's list is dormant and
  // empty, kept as stored, and not offered.
  const navList = (side: 'men') => (
    <RepeatList<SiteNavItem>
      key={arranged}
      legend="Menu"
      hint="Shown under the header on computers, and at the top of the phone menu. Up to 12 links of up to 32 characters each; about 10 fit on one line on most computers."
      items={value.nav[side]}
      onChange={(items, order) => {
        update((v) => ({ ...v, nav: { ...v.nav, [side]: items } }))
        reordered(`nav.${side}`, order)
      }}
      itemLabel={(item, i) => item.label || `Link ${i + 1}`}
      newItem={() => ({ label: '', href: '', show: 'all' })}
      addLabel="Add link"
      min={1}
      max={12}
      error={errors[`nav.${side}`]}
      render={(item, i, change) => (
        <div className={styles.row}>
          <LinkField
            legend={rowName(item, i)}
            name={`nav.${side}.${i}`}
            value={item}
            onChange={(link) => change({ ...item, ...link })}
            linkChoices={linkChoices}
            facts={facts}
            labelMax={32}
            errors={{ label: errors[`nav.${side}.${i}.label`], href: errors[`nav.${side}.${i}.href`] }}
          />
          <div className={styles.options} role="group" aria-label={`Options for ${item.label || rowName(item, i)}`}>
            <ShowsField id={`nav-${side}-${i}-show`} value={item.show} onChange={(show) => change({ ...item, show })} />
            {item.show === 'phones' || item.show === 'hidden' ? null : (
              <PanelFields
                id={`nav-${side}-${i}`}
                item={item}
                onChange={(panel) => change({ ...item, panel })}
                isCategory={categoryPaths.includes(item.href)}
                products={products}
                facts={facts}
                linkChoices={linkChoices}
                canUpload={!disabled}
                errors={errorsUnder(errors, `nav.${side}.${i}.panel`)}
              />
            )}
          </div>
          <Checkbox
            label="Use the sale colour"
            checked={item.emphasis === 'sale'}
            disabled={disabled}
            onChange={(event) => change({ ...item, emphasis: event.currentTarget.checked ? 'sale' : undefined })}
          />
        </div>
      )}
    />
  )

  const linkList = (path: 'menuLinks', legend: string, hint: string, max: number, labelMax: number) => (
    <RepeatList<SiteMenuLink>
      legend={legend}
      hint={hint}
      items={value[path]}
      onChange={(items, order) => {
        update((v) => ({ ...v, [path]: items }))
        reordered(path, order)
      }}
      itemLabel={(item, i) => withFacts(item.label, values) || `Link ${i + 1}`}
      newItem={() => ({ label: '', href: '' })}
      addLabel="Add link"
      empty="No links yet. The phone menu shows the menu above and the account links."
      max={max}
      error={errors[path]}
      render={(item, i, change) => (
        <div className={styles.row}>
          <LinkField
            legend={rowName(item, i)}
            name={`${path}.${i}`}
            value={item}
            onChange={(link) => change({ ...item, ...link })}
            linkChoices={linkChoices}
            facts={facts}
            labelMax={labelMax}
            errors={{ label: errors[`${path}.${i}.label`], href: errors[`${path}.${i}.href`] }}
          />
          <Checkbox label="Hide this link" checked={item.show === 'hidden'} disabled={disabled} onChange={(event) => change({ ...item, show: event.currentTarget.checked ? 'hidden' : 'all' })} />
        </div>
      )}
    />
  )

  return (
    <>
      {readOnly ? null : <KeptWords id="menus" staffId={staffId} doc={doc} />}
      <OfficeForm
        id={FORM}
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          setIntent(intentOf(event))
          form.onSubmit(event)
        }}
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
              Links appear in the shop in this order. Tablets show the phone menu. On computers, a link can open a panel with the shop’s categories and fabrics, and a product or photograph beside them. {ADDRESSES}
            </p>
            {navList('men')}
            {inOrder === value.nav.men || disabled ? null : (
              <Button type="button" variant="text" onClick={arrangeByCategory}>
                Use the categories’ order
              </Button>
            )}
            <Switch
              checked={value.itemCounts}
              onChange={(itemCounts) => update((v) => ({ ...v, itemCounts }))}
              label="Show the number of items"
              description="Shown beside each category in the menu’s panels, the phone menu and search."
              disabled={disabled}
            />
          </section>

          <section aria-labelledby="menus-phone" className={styles.section}>
            <h2 id="menus-phone" className={styles.title}>
              Phone menu
            </h2>
            <p className={styles.text}>{ADDRESSES}</p>
            {linkList('menuLinks', 'Phone menu links', 'Shown below the navigation links, above Sign in, Wishlist and Track an order. Up to 10 links.', 10, 48)}
          </section>

          <section aria-labelledby="menus-search" className={styles.section}>
            <h2 id="menus-search" className={styles.title}>
              Popular searches
            </h2>
            <RepeatList<{ label: string; query: string }>
              legend="Popular searches"
              hint="Suggested when search opens and when a search has no results. Up to 8."
              items={value.popularSearches}
              onChange={(items, order) => {
                update((v) => ({ ...v, popularSearches: items }))
                reordered('popularSearches', order)
              }}
              itemLabel={(item, i) => item.label || `Search ${i + 1}`}
              newItem={() => ({ label: '', query: '' })}
              addLabel="Add search"
              max={8}
              empty="No popular searches yet."
              grouped
              error={errors.popularSearches}
              render={(item, i, change) => (
                <div className={styles.pair}>
                  <Field id={`search-${i}-label`} label="Label" hint="Up to 32 characters." error={errors[`popularSearches.${i}.label`]}>
                    {(p) => <TextInput {...p} name={`popularSearches.${i}.label`} value={item.label} maxLength={32} onChange={(e) => change({ ...item, label: e.target.value })} />}
                  </Field>
                  <Field
                    id={`search-${i}-query`}
                    label="Search term"
                    hint={notOffered.includes(item.query.trim()) ? 'Not currently shown because it has no results. Up to 40 characters.' : 'Up to 40 characters.'}
                    error={errors[`popularSearches.${i}.query`]}
                  >
                    {(p) => <TextInput {...p} name={`popularSearches.${i}.query`} value={item.query} maxLength={40} onChange={(e) => change({ ...item, query: e.target.value })} />}
                  </Field>
                </div>
              )}
            />
          </section>

          <section aria-labelledby="menus-social" className={styles.section}>
            <h2 id="menus-social" className={styles.title}>
              Social media
            </h2>
            <RepeatList<SocialLink>
              legend="Social media pages"
              hint="Shown in the footer and the phone menu, in this order, and given to search engines. Up to 6."
              items={value.social}
              onChange={(items, order) => {
                update((v) => ({ ...v, social: items }))
                reordered('social', order)
              }}
              itemLabel={(item, i) => socialName(item) || `Page ${i + 1}`}
              newItem={() => ({ service: SERVICES.find((service) => !value.social.some((item) => item.service === service)) ?? 'other', name: '', href: '' })}
              addLabel="Add page"
              max={6}
              empty="No pages yet. Nothing is shown in the shop."
              grouped
              error={errors.social}
              render={(item, i, change) => (
                <div className={styles.pair}>
                  <div className={styles.group}>
                    <Field id={`social-${i}-service`} label="Service" error={errors[`social.${i}.service`]}>
                      {(p) => (
                        <Select {...p} name={`social.${i}.service`} value={item.service} onChange={(e) => change({ ...item, service: e.target.value as SocialService })}>
                          {SERVICES.map((service) => (
                            <option key={service} value={service}>
                              {SOCIAL_SERVICES[service]}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    {item.service === 'other' ? (
                      <Field id={`social-${i}-name`} label="Name" hint="As customers should read it, for example Threads. Up to 24 characters." error={errors[`social.${i}.name`]}>
                        {(p) => <TextInput {...p} name={`social.${i}.name`} value={item.name} maxLength={24} onChange={(e) => change({ ...item, name: e.target.value })} />}
                      </Field>
                    ) : null}
                  </div>
                  <Field id={`social-${i}-href`} label="Address" hint="Copied from the browser while your page is open, for example https://www.instagram.com/yourstore." error={errors[`social.${i}.href`]}>
                    {(p) => (
                      <TextInput
                        {...p}
                        name={`social.${i}.href`}
                        value={item.href}
                        maxLength={200}
                        inputMode="url"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        onChange={(e) => change({ ...item, href: e.target.value })}
                      />
                    )}
                  </Field>
                </div>
              )}
            />
          </section>

          <section aria-labelledby="menus-footer" className={styles.section}>
            <h2 id="menus-footer" className={styles.title}>
              Footer
            </h2>
            <Switch
              checked={value.footer.newsletter.on}
              onChange={(on) => update((v) => ({ ...v, footer: { ...v.footer, newsletter: { ...v.footer.newsletter, on } } }))}
              label="Offer the newsletter"
              description="Customers can sign up in the footer, at checkout and in their account. The list of subscribers and the text are kept while it is turned off."
              disabled={disabled}
            />
            {value.footer.newsletter.on ? (
              <div className={styles.pair}>
                <div className={styles.group}>
                  <Field id="footer-newsletter-title" label="Newsletter heading" hint="Shown in the footer, at checkout and in customer accounts. Up to 48 characters." error={errors['footer.newsletter.title']}>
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
                  <Field id="footer-newsletter-text" label="Newsletter text" hint={hintWithReading('Up to 120 characters.', onTheShop(value.footer.newsletter.text, values, offeredIn(facts)))} error={errors['footer.newsletter.text']}>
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
            ) : null}

            <RepeatList<Column>
              legend="Footer columns"
              hint={`Up to 4 columns of 10 links. On phones, each column opens from its heading. ${ADDRESSES}`}
              items={value.footer.columns}
              onChange={(items, order) => {
                update((v) => ({ ...v, footer: { ...v.footer, columns: items } }))
                reordered('footer.columns', order)
              }}
              itemLabel={(column, c) => column.title || `Column ${c + 1}`}
              newItem={() => ({ title: '', links: [{ label: '', href: '' }] })}
              addLabel="Add column"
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
                    <RepeatList<SiteMenuLink>
                      legend={`Links under ${column.title || `column ${c + 1}`}`}
                      items={column.links}
                      onChange={(links, order) => {
                        change({ ...column, links })
                        reordered(`footer.columns.${c}.links`, order)
                      }}
                      itemLabel={(link, i) => withFacts(link.label, values) || `Link ${i + 1}`}
                      newItem={() => ({ label: '', href: '' })}
                      addLabel="Add link"
                      min={1}
                      max={10}
                      error={under.links}
                      render={(link, i, changeLink) => (
                        <div className={styles.row}>
                          <LinkField
                            legend={rowName(link, i)}
                            name={`footer.columns.${c}.links.${i}`}
                            value={link}
                            onChange={(next) => changeLink({ ...link, ...next })}
                            linkChoices={linkChoices}
                            facts={facts}
                            labelMax={48}
                            errors={{ label: under[`links.${i}.label`], href: under[`links.${i}.href`] }}
                          />
                          <div className={styles.options} role="group" aria-label={`Options for ${link.label || rowName(link, i)}`}>
                            <ShowsField id={`footer-${c}-${i}-show`} value={link.show} onChange={(show) => changeLink({ ...link, show })} />
                          </div>
                        </div>
                      )}
                    />
                  </div>
                )
              }}
            />

            <RepeatList<string>
              legend="Payment methods"
              hint="Shown at the bottom of the footer, in order. The cards you list are also named at checkout and in the terms of sale. Up to 10, each up to 20 characters."
              items={value.footer.acceptedPayments}
              onChange={(items, order) => {
                update((v) => ({ ...v, footer: { ...v.footer, acceptedPayments: items } }))
                reordered('footer.acceptedPayments', order)
              }}
              itemLabel={(mark, i) => mark || `Payment method ${i + 1}`}
              newItem={() => ''}
              addLabel="Add payment method"
              max={10}
              error={errors['footer.acceptedPayments']}
              render={(mark, i, change) => (
                <Field id={`footer-payment-${i}`} label={`Payment method ${i + 1}`} error={errors[`footer.acceptedPayments.${i}`]}>
                  {(p) => <TextInput {...p} name={`footer.acceptedPayments.${i}`} value={mark} maxLength={20} onChange={(e) => change(e.target.value)} />}
                </Field>
              )}
            />

            <div className={styles.group}>
              <Field
                id="footer-payments-sentence"
                label="Payment methods text"
                optional
                hint="Shown on phones, and read aloud to customers who cannot see the page. Include every payment method listed above, or leave blank to show no text. Up to 160 characters."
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
              <Field id="footer-region" label="Delivery and price note" optional hint={hintWithReading('Shown in the footer and the phone menu. Leave blank to show no text. Up to 100 characters.', onTheShop(value.footer.regionLine, values, offeredIn(facts)))} error={errors['footer.regionLine']}>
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
        {readOnly ? null : <ToFinish id="menus-finish" problems={toFinish} labelFor={labelFor} />}
      </OfficeForm>

      <DraftBar
        form={FORM}
        kept
        version={doc.version}
        edited={doc.edited}
        state={state}
        drafts
        hasDraft={hasDraft}
        previewHref={PREVIEW}
        toFinish={{ id: 'menus-finish', count: Object.keys(toFinish).length }}
        pending={form.pending}
        intent={intent}
        discard={{ action: discardDocumentDraftAction, hidden: { key: KEY, version: String(doc.version) } }}
        schedule={{ at: scheduledAt, error: errors.publishAt, cancel: { action: unscheduleDocumentAction, hidden: { key: KEY, version: String(doc.version) } } }}
        readOnly={readOnly}
      />

      <div className={styles.history}>
        <VersionHistory
          versions={history}
          of={{ kind: 'document', ref: KEY }}
          viewHref={PREVIEW}
          outcome="The restored version is saved as a draft."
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
