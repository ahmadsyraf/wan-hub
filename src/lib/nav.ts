import { can, type Module, type PermissionMap } from './permissions'
import type { Level, Role } from './permissions'

export interface NavItem {
  to: string
  label: string
  icon: string
  module?: Module
  phase: number
  ownerOnly?: boolean
  /** Hidden for the Owner (e.g. My Payslips). */
  staffOnly?: boolean
  description: string
}

/** Phases built so far. Modules from later phases show under "Coming later". */
export const BUILT_PHASE = 4

// Long-term routes from the master prompt, section 2.
export const NAV: NavItem[] = [
  { to: '/orders', label: 'Orders', icon: '📋', module: 'orders', phase: 1, description: 'Track orders, design, production and installation' },
  { to: '/attendance', label: 'Attendance', icon: '🕘', phase: 3, description: 'Clock in / out with GPS and office QR' },
  { to: '/calculator', label: 'Calculator', icon: '🧮', module: 'calculator', phase: 1, description: 'Price calculator' },
  { to: '/inventory', label: 'Inventory', icon: '📦', module: 'inventory', phase: 2, description: 'Stock and movements' },
  { to: '/material-cost', label: 'Material Cost', icon: '💰', module: 'material_cost', phase: 2, description: 'Supplier prices and margins (Owner only)' },
  { to: '/staff', label: 'Staff', icon: '👥', module: 'staff', phase: 3, description: 'Staff records' },
  { to: '/finance', label: 'Finance', icon: '📊', module: 'finance', phase: 4, description: 'Revenue, expenses, profitability (Owner only)' },
  { to: '/payroll', label: 'Payroll', icon: '💵', phase: 4, ownerOnly: true, description: 'Payslips and salary transfers (Owner only)' },
  { to: '/payslips', label: 'My Payslips', icon: '🧾', phase: 4, staffOnly: true, description: 'Your payslips (PDF)' },
  { to: '/settings/users', label: 'Settings', icon: '⚙️', phase: 1, ownerOnly: true, description: 'Users, permissions and audit log' },
]

/** Lowest level that lets a user open a module's page. */
export function minLevelFor(m: Module): Level {
  if (m === 'orders' || m === 'staff') return 'limited'
  if (m === 'calculator') return 'use'
  return 'view'
}

export function visibleNav(perms: PermissionMap, role: Role): NavItem[] {
  return NAV.map((n) =>
    // For everyone but the Owner, "Staff" is only their own record: show it as My Profile.
    n.to === '/staff' && role !== 'owner' ? { ...n, to: '/profile', label: 'My Profile', icon: '👤', description: 'Your details, leave balance, skills and work record' } : n,
  ).filter((n) => {
    if (n.ownerOnly) return role === 'owner'
    if (n.staffOnly && role === 'owner') return false
    if (!n.module) return true
    return can(perms, n.module, minLevelFor(n.module))
  })
}
