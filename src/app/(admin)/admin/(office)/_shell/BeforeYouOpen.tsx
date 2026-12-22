import Link from 'next/link'
import { hideOpeningAction, showOpeningAction } from '@/app/actions/admin/before-opening'
import { countLabel } from '@/lib/admin-format'
import { leftToDo, OPENING_GROUPS, type Confirmation, type OpeningLine } from '@/lib/before-opening'
import { whenStandalone } from '@/lib/site/versions'
import { can, whoMay, type StaffRole } from '@/server/admin/permissions'
import { ActionButton } from '@/ui/admin/ActionButton'
import { AdminSection } from '@/ui/admin/AdminSection'
import { Chip } from '@/ui/admin/StatusChip'
import { Typeset } from '@/ui/Typeset'
import { ConfirmLine, Group } from './BeforeYouOpenParts'
import styles from './BeforeYouOpen.module.css'

/**
 * Before you open, at the top of Overview for managers and owners until nothing is left to do or an
 * owner hides it: each thing to do before the first order (src/lib/before-opening.ts), with its state
 * and a link to the field or screen where it is done, and a button for what only a person can tell.
 */
export function BeforeYouOpen({ lines, role, now }: { lines: readonly OpeningLine[]; role: StaffRole; now: Date }) {
  const groups = OPENING_GROUPS.map(({ key, label }) => ({ key, label, lines: lines.filter((line) => line.group === key) })).filter((group) => group.lines.length)
  const next = groups.find((group) => leftToDo(group.lines))?.key
  const done = lines.length - leftToDo(lines)
  return (
    <AdminSection
      id="before-you-open"
      title="Before you open"
      description={`The shop starts with sample details. Complete this list before you take your first order. ${done} of ${lines.length} done.`}
      actions={can(role, 'settings.edit') ? <ActionButton variant="text" label="Hide this list" pendingLabel="Hiding" action={hideOpeningAction} hidden={{}} /> : null}
      className={styles.section}
    >
      {groups.map((group) => (
        <OpeningGroup key={group.key} label={group.label} lines={group.lines} startsOpen={group.key === next} role={role} now={now} />
      ))}
    </AdminSection>
  )
}

function OpeningGroup({ label, lines, startsOpen, role, now }: { label: string; lines: readonly OpeningLine[]; startsOpen: boolean; role: StaffRole; now: Date }) {
  const left = leftToDo(lines)
  // Said once over the group where the reader can do none of it, else beside the lines they cannot do.
  const none = lines.every((line) => !can(role, line.permission))
  return (
    <Group label={label} state={left ? `${left} to do` : 'Done'} startsOpen={startsOpen}>
      {none ? <p className={styles.who}>Only {whoMay(lines[0]!.permission)} can change these.</p> : null}
      <ul className={styles.lines}>
        {lines.map((line) => {
          const mayDo = can(role, line.permission)
          return (
            <li key={line.key} className={styles.line}>
              <p className={styles.title}>{mayDo ? <Link href={line.href}>{line.title}</Link> : line.title}</p>
              <div className={styles.words}>
                {line.text ? (
                  <p className={styles.text}>
                    <Typeset text={line.text} />
                  </p>
                ) : null}
                {line.confirmed ? (
                  <p className={styles.note}>
                    Confirmed {whenStandalone(line.confirmed.at, now)} by {line.confirmed.by}.
                  </p>
                ) : null}
                {!line.done && !mayDo && !none ? <p className={styles.note}>Only {whoMay(line.permission)} can do this.</p> : null}
              </div>
              <div className={styles.state}>
                <Chip tone={line.done ? 'positive' : 'attention'}>{line.done ? 'Done' : line.state}</Chip>
              </div>
              <div className={styles.action}>{mayDo && line.confirm && (!line.done || line.confirmed) ? <ConfirmLine line={line.key} title={line.title} label={line.confirm} confirmed={line.confirmed !== null} /> : null}</div>
            </li>
          )
        })}
      </ul>
    </Group>
  )
}

/** For Settings: how much of the list is left, who hid it from Overview, and for owners the way to show it there again. */
export function OpeningStatus({ left, hidden, role, now }: { left: number; hidden: Confirmation | null; role: StaffRole; now: Date }) {
  const toDo = left ? `${countLabel(left, 'step')} to complete before your first order.` : 'Everything on the list is done.'
  return (
    <AdminSection
      id="opening"
      title="Before you open"
      description={hidden ? `${toDo} The list was hidden ${whenStandalone(hidden.at, now)} by ${hidden.by}.` : toDo}
      actions={
        hidden && can(role, 'settings.edit') ? (
          <ActionButton variant="text" label="Show the list on Overview" pendingLabel="Showing" action={showOpeningAction} hidden={{}} />
        ) : !hidden && left ? (
          <Link href="/admin#before-you-open">View the list</Link>
        ) : null
      }
      className={styles.status}
    />
  )
}
