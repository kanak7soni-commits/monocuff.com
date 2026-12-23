import { ROLE_DESCRIPTIONS, ROLE_LABELS, STAFF_ROLES } from '@/server/admin/permissions'
import type { RoleOption } from './StaffControls'

/** The role choices for the staff forms, most rights first, each with what it can do. */
export const ROLE_OPTIONS: RoleOption[] = STAFF_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role], description: ROLE_DESCRIPTIONS[role] }))
