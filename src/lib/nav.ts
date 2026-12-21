import { BanknoteIcon, CalculatorIcon, ChartColumnIcon, ClipboardListIcon, ClockIcon, CoinsIcon, PackageIcon, ReceiptTextIcon, SettingsIcon, UserIcon, UsersIcon, type LucideIcon } from 'lucide-react'
import { can, type Module, type PermissionMap } from './permissions'
import type { Level, Role } from './permissions'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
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
  { to: '/orders', label: 'Orders', icon: ClipboardListIcon, module: 'orders', phase: 1, description: 'Track orders, design, production and installation' },
  { to: '/attendance', label: 'Attendance', icon: ClockIcon, phase: 3, description: 'Clock in / out with GPS and office QR' },
  { to: '/calculator', label: 'Calculator', icon: CalculatorIcon, module: 'calculator', phase: 1, description: 'Price calculator' },
  { to: '/inventory', label: 'Inventory', icon: PackageIcon, module: 'inventory', phase: 2, description: 'Stock and movements' },
  { to: '/material-cost', label: 'Material Cost', icon: CoinsIcon, module: 'material_cost', phase: 2, description: 'Supplier prices and margins (Owner only)' },
  { to: '/staff', label: 'Staff', icon: UsersIcon, module: 'staff', phase: 3, description: 'Staff records' },
  { to: '/finance', label: 'Finance', icon: ChartColumnIcon, module: 'finance', phase: 4, description: 'Revenue, expenses, profitability (Owner only)' },
  { to: '/payroll', label: 'Payroll', icon: BanknoteIcon, phase: 4, ownerOnly: true, description: 'Payslips and salary transfers (Owner only)' },
  { to: '/payslips', label: 'My Payslips', icon: ReceiptTextIcon, phase: 4, staffOnly: true, description: 'Your payslips (PDF)' },
  { to: '/settings/users', label: 'Settings', icon: SettingsIcon, phase: 1, ownerOnly: true, description: 'Users, permissions and audit log' },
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
    n.to === '/staff' && role !== 'owner' ? { ...n, to: '/profile', label: 'My Profile', icon: UserIcon, description: 'Your details, leave balance, skills and work record' } : n,
  ).filter((n) => {
    if (n.ownerOnly) return role === 'owner'
    if (n.staffOnly && role === 'owner') return false
    if (!n.module) return true
    return can(perms, n.module, minLevelFor(n.module))
  })
}
