'use client'

import { useId, useMemo, useState, type CSSProperties, type FormEvent } from 'react'
import { restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { appearanceProblems, appearanceStyle, colourName, contrastReport, houseFaceVariable, paletteOf, rolesOf, startingAppearance, type DyeBook } from '@/lib/site/appearance'
import type { AppearanceSettings, NamedColour } from '@/lib/site/settings'
import type { HistoryRow } from '@/lib/site/versions'
import { wordmarkDrawing } from '@/lib/wordmark'
import type { SiteResult } from '@/server/admin/site/engine'
import { HOUSE_FACES, type HouseFaceKey } from '@/theme/faces'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Icon } from '@/ui/Icon'
import { toast } from '@/ui/Toast'
import { Wordmark } from '@/ui/Wordmark'
import styles from './appearance.module.css'

const KEY = 'settings.appearance'

/** The colours in the groups staff think of them in. */
const GROUPS: { title: string; note: string; colours: NamedColour[] }[] = [
  { title: 'Grounds', note: 'The page, its panels, the labels and the drawings’ paper.', colours: ['oxford', 'oxford-deep', 'poplin', 'sky', 'marker-paper'] },
  { title: 'Text and lines', note: 'Words, buttons, the edges of fields and the hairlines.', colours: ['ink', 'graphite', 'pencil', 'rule'] },
  { title: 'Accents', note: 'The thread in the edge, “In stock”, the running stitch, sale prices and errors.', colours: ['madras-green', 'bengal-red'] },
  { title: 'The footer and dark bands', note: 'The dark ground and everything on it, its thread and focus ring too.', colours: ['madras-green-deep', 'inv-text', 'inv-body', 'inv-muted', 'inv-small', 'inv-line', 'sprig', 'inv-hairline'] },
]

export interface AppearanceEditorProps {
  value: AppearanceSettings
  version: number
  /** tokens.css's dye book: the starting colours and the roles that use each. */
  book: DyeBook
  history: readonly HistoryRow[]
  readOnly: string | null
  /** The store's wordmark, for the spacing's preview. */
  wordmark: string
}

/**
 * Settings, Appearance: the named colours of the dye book, each with its swatch, name and where it
 * shows; a check of every pair of DESIGN.md §4.3 as colours change (a palette whose text would be
 * too faint is refused on saving, the pair named beside its colours); the shop's parts drawn in the
 * edited palette; the house typeface, each shown in its own face; the wordmark's spacing; and
 * "Restore the starting colours". Owners change it; managers and assistants read it.
 */
export function AppearanceEditor({ value: stored, version, book, history, readOnly, wordmark }: AppearanceEditorProps) {
  const formId = useId()
  // The editor always holds every colour (tokens.css's where the stored settings leave one out).
  const doc = useDocumentState<AppearanceSettings>({ ...stored, colours: paletteOf(stored, book), wordmarkTracking: stored.wordmarkTracking ?? book.wordmarkTracking }, version)
  const { value, setValue } = doc
  const [announce, setAnnounce] = useState('')
  const form = useAdminForm<SiteResult>(saveDocumentAction, {
    onSuccess: (result) => {
      doc.saved(result)
      toast({ message: result.message ?? 'Saved.' })
    },
  })
  const failed = form.result && !form.result.ok ? form.result : null
  const live = useMemo(() => appearanceProblems(value, book), [value, book])
  const report = useMemo(() => contrastReport(value, book), [value, book])
  const failing = report.filter((pair) => !pair.ok)
  const preview = useMemo(() => appearanceStyle(value, book) as CSSProperties, [value, book])
  const disabled = Boolean(readOnly)
  const starting = startingAppearance(book)
  const tracking = value.wordmarkTracking ?? book.wordmarkTracking
  // The drawing (src/theme/logo.ts) is shown while the wordmark is the word it spells; the spacing is for one set as text.
  const drawn = wordmarkDrawing(wordmark) !== null

  const setColour = (key: NamedColour, hex: string) => setValue((v) => ({ ...v, colours: { ...v.colours, [key]: hex.toLowerCase() } }))
  const restoreStarting = () => {
    setValue((v) => ({ ...v, colours: { ...starting.colours } }))
    setAnnounce('The starting colours are back in the form. Save to put them on the shop.')
    toast({ message: 'The starting colours are back in the form. Save to put them on the shop.' })
  }
  const changedCount = (Object.keys(book.colours) as NamedColour[]).filter((key) => (value.colours[key] ?? book.colours[key]) !== book.colours[key]).length

  return (
    <>
      <form id={`${formId}-form`} onSubmit={(event: FormEvent<HTMLFormElement>) => form.onSubmit(event)} noValidate className={styles.layout}>
        <input type="hidden" name="key" value={KEY} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(value)} />
        <p className="visually-hidden" aria-live="polite">
          {announce}
        </p>

        <fieldset disabled={disabled} className={styles.fields}>
          <legend className="visually-hidden">Appearance</legend>

          <section aria-labelledby={`${formId}-colours`} className={styles.section}>
            <div className={styles.sectionHead}>
              <h2 id={`${formId}-colours`} className={styles.title}>
                Colours
              </h2>
              <p className={styles.text}>Each colour changes everything listed under it, on every page of the shop. The office keeps its own colours.</p>
              {readOnly ? null : (
                <button type="button" className={styles.textButton} onClick={restoreStarting} disabled={changedCount === 0}>
                  Restore the starting colours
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
                        <p id={`${id}-roles`} className={styles.roles}>
                          {rolesOf(book, key).join('. ')}.
                        </p>
                        {changed && !readOnly ? (
                          <button
                            type="button"
                            className={styles.textButton}
                            onClick={() => {
                              setColour(key, book.colours[key])
                              setAnnounce(`${colourName(key)} is back to its starting colour.`)
                            }}
                          >
                            Back to the starting {colourName(key).toLowerCase()}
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
                    {failing.length === 1 ? 'One pair of colours is too faint to read.' : `${failing.length} pairs of colours are too faint to read.`} The shop keeps its colours until this is put right.
                  </p>
                  <ul className={styles.checkList}>
                    {failing.map((pair) => (
                      <li key={pair.label}>{pair.message}</li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className={styles.checkTitle}>Every pair of colours is easy to read: all {report.length} pass the contrast check.</p>
              )}
            </div>
          </section>

          <section aria-labelledby={`${formId}-face`} className={styles.section}>
            <h2 id={`${formId}-face`} className={styles.title}>
              House typeface
            </h2>
            <p className={styles.text}>Headings, product names and the journal. Prices and the rest of the shop keep their own typeface, which has the rupee sign.</p>
            <div role="radiogroup" aria-labelledby={`${formId}-face`} className={styles.faces}>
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

          <section aria-labelledby={`${formId}-wordmark`} className={styles.section}>
            <h2 id={`${formId}-wordmark`} className={styles.title}>
              Wordmark
            </h2>
            <p className={styles.text}>
              {drawn
                ? 'The shop shows the drawn wordmark, which keeps its own spacing. The space below is for a wordmark set as text, if one of your own is typed in Store details.'
                : 'Your wordmark is set as text in the house typeface, spaced as below.'}
            </p>
            <label htmlFor={`${formId}-tracking`} className={styles.label}>
              Space between its letters, when set as text
            </label>
            <p className={styles.text} id={`${formId}-tracking-hint`}>
              {Math.round(tracking * 100)}% of the letters’ height{Math.abs(tracking - book.wordmarkTracking) < 1e-9 ? ', as the shop started' : ''}.
            </p>
            <input
              id={`${formId}-tracking`}
              type="range"
              min={0}
              max={0.6}
              step={0.01}
              value={tracking}
              aria-describedby={`${formId}-tracking-hint`}
              aria-valuetext={`${Math.round(tracking * 100)}% of the letters’ height`}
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
          <p className={styles.text}>The shop’s parts in these colours and typeface, before they are saved.</p>
          <div data-palette="preview" style={preview} className={styles.preview}>
            <div className={styles.pSelvedge} aria-hidden="true" />
            <div className={styles.pHeader}>
              <Wordmark wordmark={wordmark} className={styles.pWordmark} />
            </div>
            <div className={styles.pBody}>
              <p className={styles.pKicker}>New in</p>
              <p className={styles.pHeading}>Linen for a Delhi summer</p>
              <p className={styles.pText}>Cotton-linen, cut and sewn in India.</p>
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
              <p className={styles.pPanel}>Order summary on a panel, with a link that turns to the alert colour.</p>
            </div>
            <div className={styles.pFooter}>
              <p className={styles.pFooterTitle}>Client services</p>
              <p className={styles.pFooterText}>Monday to Saturday, 10 am to 7 pm</p>
              <p className={styles.pFooterSmall}>Prices in ₹, including GST.</p>
            </div>
          </div>
        </aside>

        <div className={styles.alerts}>{failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}</div>
      </form>

      <DraftBar form={`${formId}-form`} version={doc.version} state="What you see is on the shop. Saving changes every page at once; the office keeps its own colours." drafts={false} pending={form.pending} readOnly={readOnly} />

      <div className={styles.history}>
        <VersionHistory
          versions={history}
          outcome="Every page of the shop shows it at once. A version whose colours are too faint to read is refused."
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
