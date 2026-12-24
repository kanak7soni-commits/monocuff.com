'use client'

import { useId, useMemo, useState, type CSSProperties, type FormEvent } from 'react'
import { restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { listed } from '@/lib/pay-methods'
import { appearanceProblems, appearanceStyle, colourCode, colourName, contrastReport, houseFaceVariable, paletteOf, rolesOf, startingAppearance, storyGroundsLeftOut, type DyeBook } from '@/lib/site/appearance'
import type { AppearanceSettings, Brand, NamedColour } from '@/lib/site/settings'
import type { HistoryRow } from '@/lib/site/versions'
import { wordmarkDrawing } from '@/lib/wordmark'
import type { SiteResult } from '@/server/admin/site/engine'
import { HOUSE_FACES, type HouseFaceKey } from '@/theme/faces'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Icon } from '@/ui/Icon'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { Wordmark } from '@/ui/Wordmark'
import styles from './appearance.module.css'

const KEY = 'settings.appearance'

/** The colours in the groups staff think of them in. */
const GROUPS: { title: string; note: string; colours: NamedColour[] }[] = [
  { title: 'Backgrounds', note: 'The page, panels, labels and drawings.', colours: ['oxford', 'oxford-deep', 'poplin', 'sky', 'marker-paper'] },
  { title: 'Text and borders', note: 'Text, icons, field borders and divider lines.', colours: ['ink', 'graphite', 'pencil', 'rule'] },
  { title: 'Buttons', note: 'Filled buttons. The text on them is light or dark, whichever is easier to read.', colours: ['button'] },
  { title: 'Accents', note: 'The stripe at the top of the page, “In stock”, underlined words, sale prices and errors.', colours: ['madras-green', 'bengal-red'] },
  { title: 'Footer and dark sections', note: 'Dark backgrounds, with the text, borders and stripe on them.', colours: ['madras-green-deep', 'inv-text', 'inv-body', 'inv-muted', 'inv-small', 'inv-line', 'sprig', 'inv-hairline'] },
]

export interface AppearanceEditorProps {
  value: AppearanceSettings
  version: number
  /** tokens.css's dye book: the starting colours and the roles that use each. */
  book: DyeBook
  history: readonly HistoryRow[]
  readOnly: string | null
  /** The store's wordmark and logo, for the preview. */
  brand: Brand
}

/**
 * Settings, Appearance: the named colours of the dye book, each with its swatch, name, code (typed or
 * picked) and where it shows; a check of every pair of DESIGN.md §4.3 as colours change (a palette whose text would be
 * too faint is refused on saving, the pair named beside its colours); the shop's parts drawn in the
 * edited palette; the house typeface, each shown in its own face; the wordmark's spacing; and
 * "Restore default colours". Owners change it; managers and assistants read it.
 */
export function AppearanceEditor({ value: stored, version, book, history, readOnly, brand }: AppearanceEditorProps) {
  const formId = useId()
  // The editor always holds every colour (tokens.css's where the stored settings leave one out).
  const doc = useDocumentState<AppearanceSettings>({ ...stored, colours: paletteOf(stored, book), wordmarkTracking: stored.wordmarkTracking ?? book.wordmarkTracking }, version)
  const { value, setValue } = doc
  const [announce, setAnnounce] = useState('')
  const form = useAdminForm<SiteResult>(saveDocumentAction, {
    onSuccess: (result) => {
      doc.saved(result)
      toast({ message: result.message ?? 'Appearance saved.' })
    },
  })
  const failed = form.result && !form.result.ok ? form.result : null
  const live = useMemo(() => appearanceProblems(value, book), [value, book])
  const report = useMemo(() => contrastReport(value, book), [value, book])
  const leftOut = useMemo(() => storyGroundsLeftOut(value, book), [value, book])
  const failing = report.filter((pair) => !pair.ok)
  const preview = useMemo(() => appearanceStyle(value, book) as CSSProperties, [value, book])
  const disabled = Boolean(readOnly)
  const starting = startingAppearance(book)
  const tracking = value.wordmarkTracking ?? book.wordmarkTracking
  // The drawing (src/theme/logo.ts) is shown while the wordmark is the word it spells; the spacing is for one set as text.
  const drawn = wordmarkDrawing(brand.wordmark) !== null

  // A code being typed, by colour, until it is one: sent as it is, so the save says what is wrong with it.
  const [typed, setTyped] = useState<Partial<Record<NamedColour, string>>>({})
  // Another version in the form (restored, or saved by someone else): nothing is half typed any more.
  const [typedOver, setTypedOver] = useState(doc.loaded)
  if (typedOver !== doc.loaded) {
    setTypedOver(doc.loaded)
    setTyped({})
  }
  const setColour = (key: NamedColour, hex: string) => {
    setTyped((current) => ({ ...current, [key]: undefined }))
    setValue((v) => ({ ...v, colours: { ...v.colours, [key]: hex.toLowerCase() } }))
  }
  const typeCode = (key: NamedColour, text: string) => {
    const code = colourCode(text)
    if (code) setColour(key, code)
    else doc.touch()
    // Kept as typed until the field is left, so "1a6047" does not gain its # under the cursor.
    setTyped((current) => ({ ...current, [key]: text }))
  }
  const leaveCode = (key: NamedColour) => setTyped((current) => (colourCode(current[key] ?? '') ? { ...current, [key]: undefined } : current))
  const sent = { ...value, colours: { ...value.colours, ...Object.fromEntries(Object.entries(typed).filter(([, text]) => text !== undefined && !colourCode(text))) } }
  const restoreStarting = () => {
    setTyped({})
    setValue((v) => ({ ...v, colours: { ...starting.colours } }))
    setAnnounce('The default colours are restored in the form. Save your changes to apply them to the shop.')
    toast({ message: 'The default colours are restored in the form. Save your changes to apply them to the shop.' })
  }
  const changedCount = (Object.keys(book.colours) as NamedColour[]).filter((key) => (value.colours[key] ?? book.colours[key]) !== book.colours[key]).length

  return (
    <>
      <OfficeForm id={`${formId}-form`} onSubmit={(event: FormEvent<HTMLFormElement>) => form.onSubmit(event)} noValidate className={styles.layout}>
        <input type="hidden" name="key" value={KEY} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(sent)} />
        <p className="visually-hidden" aria-live="polite">
          {announce}
        </p>

        <fieldset disabled={disabled} className={styles.fields}>
          <legend className="visually-hidden">Appearance</legend>

          <section aria-labelledby="appearance-colours" className={styles.section}>
            <div className={styles.sectionHead}>
              <h2 id="appearance-colours" className={styles.title}>
                Colours
              </h2>
              <p className={styles.text}>Each colour applies to the items listed below it, on every page of the shop. Choose a colour, or enter its code, such as {book.colours['madras-green']}. The office is not affected.</p>
              {readOnly ? null : (
                <button type="button" className={styles.textButton} onClick={restoreStarting} disabled={changedCount === 0}>
                  Restore default colours
                </button>
              )}
            </div>
            {GROUPS.map((group) => (
              <fieldset key={group.title} className={styles.group}>
                <legend className={styles.groupTitle}>{group.title}</legend>
                <p className={styles.text}>{group.note}</p>
                <ul role="list" className={styles.colours}>
                  {group.colours.map((key) => {
                    const id = `${formId}-${key}`
                    const problem = form.errors[`colours.${key}`] ?? live[`colours.${key}`]
                    const current = value.colours[key] ?? book.colours[key]
                    const changed = current !== book.colours[key]
                    return (
                      <li key={key} className={styles.colour} data-invalid={problem ? true : undefined}>
                        <label htmlFor={id} className={styles.swatchLabel}>
                          <span className={styles.swatch} style={{ background: current }} aria-hidden="true" />
                          <span className={styles.colourName}>{colourName(key)}</span>
                        </label>
                        <input
                          id={id}
                          type="color"
                          name={`colours.${key}`}
                          className={styles.picker}
                          value={current}
                          onChange={(e) => setColour(key, e.target.value)}
                          aria-describedby={`${id}-roles${problem ? ` ${id}-problem` : ''}`}
                          aria-invalid={problem ? true : undefined}
                        />
                        {/* Named as the picker is, so that a problem with the colour goes as its code is corrected; the form sends `value`. */}
                        <TextInput
                          name={`colours.${key}`}
                          aria-label={`${colourName(key)} code`}
                          className={styles.code}
                          value={typed[key] ?? current}
                          onChange={(e) => typeCode(key, e.target.value)}
                          onBlur={() => leaveCode(key)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.preventDefault()
                          }}
                          autoComplete="off"
                          spellCheck={false}
                          // Longer than a code: one copied with a space before it is not cut short.
                          maxLength={20}
                          aria-describedby={problem ? `${id}-problem` : undefined}
                          aria-invalid={problem ? true : undefined}
                        />
                        <p id={`${id}-roles`} className={styles.roles}>
                          {rolesOf(book, key).join('. ')}.
                        </p>
                        {changed && !readOnly ? (
                          <button
                            type="button"
                            className={styles.textButton}
                            onClick={() => {
                              setColour(key, book.colours[key])
                              setAnnounce(`${colourName(key)} is restored to its default colour.`)
                            }}
                          >
                            Restore default {colourName(key).toLowerCase()}
                          </button>
                        ) : null}
                        {problem ? (
                          <p id={`${id}-problem`} className={styles.problem}>
                            <Icon name="alert" size={16} />
                            <span>{problem}</span>
                          </p>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              </fieldset>
            ))}
            <div className={failing.length ? `${styles.check} ${styles.checkFailing}` : styles.check} role="status" aria-live="polite">
              {failing.length ? (
                <>
                  <p className={styles.checkTitle}>
                    {failing.length === 1 ? 'One colour pair is too faint to read.' : `${failing.length} colour pairs are too faint to read.`} The shop keeps its current colours until this is corrected.
                  </p>
                  <ul className={styles.checkList}>
                    {failing.map((pair) => (
                      <li key={pair.label}>{pair.message}</li>
                    ))}
                  </ul>
                </>
              ) : (
                <>
                  <p className={styles.checkTitle}>All {report.length} colour pairs are easy to read.</p>
                  {leftOut.length ? (
                    <p>
                      Journal stories with a {listed(leftOut, 'or')} background are shown on the page background, because text, borders or buttons would not be clear on{' '}
                      {leftOut.length === 1 ? 'it' : 'them'} in these colours.
                    </p>
                  ) : null}
                </>
              )}
            </div>
          </section>

          <section aria-labelledby="appearance-face" className={styles.section}>
            <h2 id="appearance-face" className={styles.title}>
              Heading font
            </h2>
            <p className={styles.text}>Used for headings, product names and the journal. Prices and all other text keep their own font.</p>
            <div role="radiogroup" aria-labelledby="appearance-face" className={styles.faces}>
              {HOUSE_FACES.map((face) => (
                <label key={face.key} className={styles.face} data-checked={value.houseFace === face.key ? true : undefined}>
                  <input type="radio" name="houseFace" value={face.key} checked={value.houseFace === face.key} onChange={() => setValue((v) => ({ ...v, houseFace: face.key as HouseFaceKey }))} className={styles.radio} />
                  <span className={styles.faceName}>{face.label}</span>
                  <span className={styles.specimen} style={{ fontFamily: `var(${houseFaceVariable(face.key)}), Georgia, serif` }} aria-hidden="true">
                    The Oxford Shirt
                    <em> in Oxford cotton</em>
                  </span>
                </label>
              ))}
            </div>
          </section>

          <section aria-labelledby="appearance-wordmark" className={styles.section}>
            <h2 id="appearance-wordmark" className={styles.title}>
              Wordmark
            </h2>
            <p className={styles.text}>
              {drawn
                ? 'The shop uses its standard wordmark, which has fixed spacing. The setting below applies only if you enter your own wordmark in Store details.'
                : 'Your wordmark is shown in the heading font, with the letter spacing below.'}
            </p>
            <label htmlFor={`${formId}-tracking`} className={styles.label}>
              Letter spacing
            </label>
            <p className={styles.text} id={`${formId}-tracking-hint`}>
              {Math.round(tracking * 100)}% of the letter height{Math.abs(tracking - book.wordmarkTracking) < 1e-9 ? ' (default)' : ''}.
            </p>
            <input
              id={`${formId}-tracking`}
              name="wordmarkTracking"
              type="range"
              min={0}
              max={0.6}
              step={0.01}
              value={tracking}
              aria-describedby={`${formId}-tracking-hint`}
              aria-valuetext={`${Math.round(tracking * 100)}% of the letter height`}
              onChange={(e) => setValue((v) => ({ ...v, wordmarkTracking: Number(e.target.value) }))}
              className={styles.range}
            />
            {form.errors.wordmarkTracking ? <p className={styles.problem}>{form.errors.wordmarkTracking}</p> : null}
          </section>
        </fieldset>

        <aside aria-labelledby={`${formId}-preview`} className={styles.previewColumn}>
          <h2 id={`${formId}-preview`} className={styles.title}>
            Preview
          </h2>
          <p className={styles.text}>How the shop will look once you save these changes.</p>
          <div data-palette="preview" style={preview} className={styles.preview}>
            <div className={styles.pSelvedge} aria-hidden="true" />
            <div className={styles.pHeader}>
              <Wordmark brand={brand} className={styles.pWordmark} />
            </div>
            <div className={styles.pBody}>
              <p className={styles.pKicker}>New in</p>
              <p className={styles.pHeading}>Linen for warm days</p>
              <p className={styles.pText}>Breathable cotton-linen, made in India.</p>
              <p className={styles.pMuted}>Free returns within 15 days.</p>
              <div className={styles.pCard}>
                <span className={styles.pTag}>New season</span>
                <p className={styles.pName}>
                  The Chambray Shirt <em>in chambray</em>
                </p>
                <p className={`price ${styles.pPrice}`}>
                  <span className={styles.pSale}>₹899</span> <s className={styles.pWas}>₹1,049</s>
                </p>
                <p className={styles.pStock}>In stock</p>
              </div>
              <div className={styles.pSizes} aria-hidden="true">
                <span className={styles.pSize}>S</span>
                <span className={`${styles.pSize} ${styles.pSizeOn}`}>M</span>
                <span className={styles.pSize}>L</span>
              </div>
              <span className={styles.pPrimary}>Add to bag</span>
              <span className={styles.pSecondary}>Add to wishlist</span>
              <p className={styles.pError}>Please choose a size.</p>
              <p className={styles.pPanel}>Order summary</p>
            </div>
            <div className={styles.pFooter}>
              <p className={styles.pFooterTitle}>Customer care</p>
              <p className={styles.pFooterText}>Monday to Saturday, 10 am to 7 pm</p>
              <p className={styles.pFooterSmall}>Prices in ₹, including GST.</p>
            </div>
          </div>
        </aside>

        <div className={styles.alerts}>{failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}</div>
      </OfficeForm>

      <DraftBar form={`${formId}-form`} version={doc.version} edited={doc.edited} state="Changes appear on every page of the shop as soon as you save." drafts={false} pending={form.pending} readOnly={readOnly} />

      <div className={styles.history}>
        <VersionHistory
          versions={history}
          of={{ kind: 'document', ref: KEY }}
          outcome="The restored appearance applies to every page of the shop immediately. A version with colours too faint to read cannot be restored."
          restore={
            readOnly
              ? undefined
              : {
                  action: restoreDocumentAction,
                  hidden: { key: KEY, version: String(doc.version) },
                  onRestored: (result) => {
                    if (result.value && result.version) {
                      const restored = result.value as AppearanceSettings
                      doc.replace({ ...restored, colours: paletteOf(restored, book), wordmarkTracking: restored.wordmarkTracking ?? book.wordmarkTracking }, result.version)
                    }
                  },
                }
          }
        />
      </div>
    </>
  )
}
