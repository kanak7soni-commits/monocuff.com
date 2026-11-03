'use client'

import { useId, useState, useTransition } from 'react'
import { sideDialogAction, turnSideAction } from '@/app/actions/admin/site/sides'
import type { DialogWords, Line } from '@/lib/admin-sides'
import type { Side } from '@/lib/sides'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { Chip } from '@/ui/admin/StatusChip'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Textarea } from '@/ui/Textarea'
import styles from './sides.module.css'

/** One side's row, worded on the server (src/lib/admin-sides.ts). */
export interface SideRow {
  side: Side
  name: string
  open: boolean
  line: string
  muted: string | null
  /** In place of the button for the only side on. */
  note: string | null
  /** The owner may turn this side on or off now. */
  canTurn: boolean
}

/**
 * The two rows of Catalogue, Women and Men and the owner's dialogs (spec/SIDES.md §20.2–§20.5).
 * "Turn off Men" reads the numbers when it is pressed (sideDialogAction) and opens the office's
 * ConfirmDialog with them, a note for the history and the confirming button; once it is done the
 * notice above the rows says what changed (`role="status"`), and the page is drawn again with the
 * new state and history.
 */
export function SidesPanel({ rows, version }: { rows: SideRow[]; version: number }) {
  const [dialog, setDialog] = useState<{ side: Side; open: boolean; words: DialogWords } | null>(null)
  const [open, setOpen] = useState(false)
  const [opening, startOpening] = useTransition()
  const [asking, setAsking] = useState<Side | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  function ask(side: Side, open: boolean) {
    setProblem(null)
    setAsking(side)
    startOpening(async () => {
      try {
        const answer = await sideDialogAction(side, open)
        if (answer.ok) {
          setDialog({ side, open, words: answer.words })
          setOpen(true)
        }
        else setProblem(answer.message)
      } catch {
        setProblem('The numbers could not be read just now. Please try again.')
      } finally {
        setAsking(null)
      }
    })
  }

  return (
    <>
      {notice ? (
        <div role="status" className={styles.notice}>
          <Icon name="check-circle" size={18} />
          <p>
            {notice}{' '}
            <a href="/" target="_blank" rel="noopener">
              View the shop<span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          </p>
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className={styles.problem}>
          <Icon name="alert" size={16} /> {problem}
        </p>
      ) : null}

      <div className={styles.rows}>
        {rows.map((row) => (
          <section key={row.side} className={styles.row} aria-labelledby={`side-${row.side}`}>
            <div className={styles.name}>
              <h2 id={`side-${row.side}`} className={styles.sideName}>
                {row.name}
              </h2>
              <p className={styles.chip}>{row.open ? <Chip tone="positive">On</Chip> : <Chip tone="neutral">Off</Chip>}</p>
            </div>
            <div className={styles.facts}>
              <p>{row.line}</p>
              {row.muted ? <p className={styles.muted}>{row.muted}</p> : null}
            </div>
            <div className={styles.action}>
              {row.canTurn ? (
                <Button variant="secondary" aria-haspopup="dialog" loading={opening && asking === row.side} loadingLabel="Reading the numbers" onClick={() => ask(row.side, !row.open)}>
                  {row.open ? `Turn off ${row.name}` : `Turn on ${row.name}`}
                </Button>
              ) : null}
              {row.note ? <small className={styles.note}>{row.note}</small> : null}
            </div>
          </section>
        ))}
      </div>

      {/* Always mounted, so it opens (and closes) as the office's dialogs do; it keeps the last words while it slides away. */}
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title={dialog?.words.title ?? ''}
        confirmLabel={dialog?.words.confirmLabel ?? ''}
        pendingLabel={dialog?.words.pendingLabel}
        hidden={dialog ? { side: dialog.side, open: dialog.open ? 'on' : 'off', version: String(version) } : {}}
        action={turnSideAction}
        onDone={(result) => {
          setOpen(false)
          setNotice(result.message ?? null)
        }}
      >
        {dialog ? <DialogBody words={dialog.words} /> : null}
      </ConfirmDialog>
    </>
  )
}

function LineText({ line }: { line: Line }) {
  return (
    <>
      {line.parts.map((part, index) => (part.strong ? <b key={index}>{part.text}</b> : <span key={index}>{part.text}</span>))}
      {line.link ? (
        <>
          {' '}
          <a href={line.link.href} {...(line.link.href.startsWith('/admin/preview') ? { target: '_blank', rel: 'noopener' } : {})}>
            {line.link.label}
            {line.link.href.startsWith('/admin/preview') ? <span className="visually-hidden"> (opens in a new tab)</span> : null}
          </a>
        </>
      ) : null}
    </>
  )
}

/** What the change does, in the dialog's sections. */
function DialogBody({ words }: { words: DialogWords }) {
  const id = useId()
  return (
    <div className={styles.dialog}>
      <p className={styles.lead}>
        <LineText line={words.intro} />
      </p>
      {words.sections.map((section, index) => (
        <section key={section.heading} aria-label={section.heading}>
          <h3 className={styles.dialogHeading}>{section.heading}</h3>
          {index === 0 && words.notice ? (
            <p className={styles.nothingNotice}>
              <Icon name="info" size={16} /> {words.notice}
            </p>
          ) : null}
          <ul className={section.heading === 'Worth reading again' ? styles.check : styles.what}>
            {section.lines.map((line, i) => (
              <li key={i}>
                <LineText line={line} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {/* The note is the dialog's own field, after the numbers, so the owner reads them first (no field takes focus on opening). */}
      <div className={styles.noteField}>
        <Field id={`${id}-note`} label="Note for the history" optional hint={words.noteHint}>
          {(props) => <Textarea {...props} name="note" maxLength={280} rows={3} />}
        </Field>
      </div>
    </div>
  )
}
