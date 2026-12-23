'use client'

import { useId } from 'react'
import { addStaffAction, changeStaffRoleAction, deactivateStaffAction, reactivateStaffAction, resetStaffPasswordAction, updateStaffAction } from '@/app/actions/admin/staff'
import { roleWithArticle, staffSeen } from '@/lib/admin-staff'
import { givenName } from '@/lib/given-name'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { FormDialog } from '@/ui/admin/FormDialog'
import { PasswordDialog } from '@/ui/admin/PasswordDialog'
import { Field } from '@/ui/Field'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { TextInput } from '@/ui/TextInput'
import styles from './staff.module.css'

export interface RoleOption {
  value: 'owner' | 'manager' | 'assistant'
  label: string
  description: string
}

/**
 * Add staff member: name, email address and role (an assistant unless chosen otherwise: the least
 * a new person needs). The temporary password is shown once in the dialog afterwards.
 */
export function AddStaffButton({ roles }: { roles: readonly RoleOption[] }) {
  const id = useId()
  return (
    <PasswordDialog
      trigger={{ label: 'Add staff member', variant: 'primary' }}
      title="Add staff member"
      doneTitle="Staff member added"
      confirmLabel="Add staff member"
      pendingLabel="Adding staff member"
      action={addStaffAction}
      fieldNames={['name', 'email', 'role']}
      intro={<p>They sign in with their email address and a temporary password, which is shown to you once, and then set their own.</p>}
    >
      {({ errors, pending }) => (
        <>
          <Field id={`${id}-name`} label="Full name" error={errors.name}>
            {(props) => <TextInput {...props} name="name" autoComplete="off" maxLength={80} disabled={pending} data-autofocus />}
          </Field>
          <Field id={`${id}-email`} label="Email address" hint="Work email address, used to sign in." error={errors.email}>
            {(props) => <TextInput {...props} name="email" type="email" inputMode="email" autoComplete="off" spellCheck={false} maxLength={254} disabled={pending} />}
          </Field>
          <RadioCardGroup legend="Role" error={errors.role}>
            {roles.map((role) => (
              <RadioCard
                key={role.value}
                name="role"
                value={role.value}
                defaultChecked={role.value === 'assistant'}
                title={role.label}
                description={role.description}
                disabled={pending}
              />
            ))}
          </RadioCardGroup>
        </>
      )}
    </PasswordDialog>
  )
}

/** Edit a staff member's name and email address, one's own included. */
export function EditStaffButton({ id, name, email }: { id: string; name: string; email: string }) {
  const field = useId()
  return (
    <FormDialog
      trigger={{ label: 'Edit details' }}
      title="Edit staff member"
      confirmLabel="Save changes"
      pendingLabel="Saving"
      hidden={{ id, seen: staffSeen({ name, email }) }}
      action={updateStaffAction}
      fieldNames={['name', 'email']}
    >
      {({ errors, pending }) => (
        <>
          <Field id={`${field}-name`} label="Full name" error={errors.name}>
            {(props) => <TextInput {...props} name="name" defaultValue={name} autoComplete="off" maxLength={80} disabled={pending} data-autofocus />}
          </Field>
          <Field id={`${field}-email`} label="Email address" hint="Used to sign in. The password does not change." error={errors.email}>
            {(props) => <TextInput {...props} name="email" type="email" inputMode="email" defaultValue={email} autoComplete="off" spellCheck={false} maxLength={254} disabled={pending} />}
          </Field>
        </>
      )}
    </FormDialog>
  )
}

export interface StaffMemberActionsProps {
  id: string
  name: string
  role: RoleOption['value']
  active: boolean
  /** Browsers they are signed in on now. */
  sessions: number
  roles: readonly RoleOption[]
  /** The only active owner: their role cannot be changed nor the account deactivated. */
  lastOwner: boolean
}

function devices(n: number): string {
  return `${n} ${n === 1 ? 'device' : 'devices'}`
}

/**
 * The changes an owner can make to someone else's account, each asked about first.
 *
 * Each dialog has a key of its own, so it keeps its place when the page refreshes after a change.
 * Reactivate in particular stays rendered (its button hidden) once the person is active again:
 * otherwise the refresh that follows reactivating would take the dialog away, and with it the
 * temporary password it was showing, which is never shown again.
 */
export function StaffMemberActions({ id, name, role, active, sessions, roles, lastOwner }: StaffMemberActionsProps) {
  const first = givenName(name) ?? name
  const signedOut = sessions ? ` ${first} is signed in on ${devices(sessions)} and will be signed out immediately.` : ''

  return (
    <>
      {active && !lastOwner ? (
        <ConfirmDialog
          key="role"
          trigger={{ label: 'Change role' }}
          title={`Change ${name}’s role?`}
          confirmLabel="Change role"
          pendingLabel="Changing role"
          hidden={{ id }}
          action={changeStaffRoleAction}
          fields={[
            {
              name: 'role',
              label: 'New role',
              kind: 'select',
              // Fewest rights first, so the role offered first is never the most powerful one.
              options: [...roles]
                .reverse()
                .filter((r) => r.value !== role)
                .map((r) => ({ value: r.value, label: r.label })),
            },
          ]}
        >
          <p>The change applies immediately on every device {first} is signed in on.</p>
          <dl className={styles.roles}>
            {roles.map((r) => (
              <div key={r.value} className={styles.roleRow}>
                <dt>
                  {r.label}
                  {r.value === role ? <span className={styles.current}> (current)</span> : null}
                </dt>
                <dd>{r.description}</dd>
              </div>
            ))}
          </dl>
        </ConfirmDialog>
      ) : null}
      {active ? (
        <PasswordDialog
          key="reset"
          trigger={{ label: 'Reset password' }}
          title={`Reset ${name}’s password?`}
          doneTitle="Password reset"
          confirmLabel="Reset password"
          pendingLabel="Resetting password"
          hidden={{ id }}
          action={resetStaffPasswordAction}
          intro={
            <p>
              A temporary password is shown to you once, and {first} must set a new one when signing in.{signedOut} The current password will stop
              working.
            </p>
          }
        />
      ) : null}
      {active && !lastOwner ? (
        <ConfirmDialog
          key="deactivate"
          trigger={{ label: 'Deactivate' }}
          title={`Deactivate ${name}?`}
          confirmLabel={`Deactivate ${name}`}
          pendingLabel="Deactivating"
          hidden={{ id }}
          action={deactivateStaffAction}
        >
          <p>
            {first} will no longer be able to sign in to the office.{signedOut} Their activity stays in the history. You can reactivate the account later with a
            new temporary password.
          </p>
        </ConfirmDialog>
      ) : null}
      <PasswordDialog
        key="reactivate"
        trigger={{ label: 'Reactivate', variant: 'primary', hidden: active }}
        title={`Reactivate ${name}?`}
        doneTitle="Staff member reactivated"
        confirmLabel={`Reactivate ${name}`}
        pendingLabel="Reactivating"
        hidden={{ id }}
        action={reactivateStaffAction}
        intro={
          <p>
            {first} can sign in again as {roleWithArticle(role)}, with a temporary password that is shown to you once. The old password no longer works.
          </p>
        }
      />
    </>
  )
}
