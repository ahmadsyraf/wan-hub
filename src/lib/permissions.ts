// Roles, modules and permission levels.
// The default matrix below is the DRAFT from the master prompt (section 3).
// The Owner can change every cell in Settings without code changes; the values
// here are only the starting point (they are also seeded by the SQL migration).

export const ROLES = ['owner', 'admin', 'designer', 'production'] as const
export type Role = (typeof ROLES)[number]

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  admin: 'Admin',
  designer: 'Designer',
  production: 'Production',
}

export const LEVELS = ['none', 'view', 'limited', 'use', 'manage', 'full'] as const
export type Level = (typeof LEVELS)[number]

export const levelRank = (l: Level): number => LEVELS.indexOf(l)

export const MODULES = [
  'calculator',
  'orders',
  'design',
  'production',
  'installation',
  'pricing',
  'discount',
  'inventory',
  'material_cost',
  'staff',
  'finance',
] as const
export type Module = (typeof MODULES)[number]

export type PermissionMap = Record<Module, Level>

interface ModuleInfo {
  label: string
  phase: number
  /** Levels that make sense for this module, with labels shown in Settings. */
  options: Partial<Record<Level, string>>
}

export const MODULE_INFO: Record<Module, ModuleInfo> = {
  calculator: { label: 'Price Calculator', phase: 1, options: { none: 'No access', use: 'Use', full: 'Full' } },
  orders: {
    label: 'Order Management',
    phase: 1,
    options: {
      none: 'No access',
      limited: 'Assigned jobs only',
      use: 'Design-related + own orders',
      manage: 'Manage all orders',
      full: 'Full',
    },
  },
  design: {
    label: 'Design',
    phase: 1,
    options: { none: 'No access', view: 'View approved artwork', manage: 'Manage', full: 'Full' },
  },
  production: {
    label: 'Production',
    phase: 1,
    options: { none: 'No access', view: 'View', use: 'Update assigned jobs', manage: 'Manage', full: 'Full' },
  },
  installation: {
    label: 'Installation',
    phase: 1,
    options: {
      none: 'No access',
      view: 'View',
      use: 'Update assigned jobs',
      manage: 'Manage scheduling',
      full: 'Full',
    },
  },
  pricing: {
    label: 'Order selling price & payment',
    phase: 1,
    options: { none: 'Hidden', view: 'View', manage: 'Enter prices & payment', full: 'Full' },
  },
  discount: {
    label: 'Discounts',
    phase: 1,
    options: { none: 'Not allowed', use: 'Allowed (configured by Owner)', full: 'Full' },
  },
  inventory: {
    label: 'Inventory',
    phase: 2,
    options: { none: 'No access', view: 'View', limited: 'Limited stock updates', manage: 'Manage', full: 'Full' },
  },
  material_cost: { label: 'Material Cost', phase: 2, options: { none: 'No access', full: 'Full' } },
  staff: { label: 'Staff Management', phase: 3, options: { limited: 'Own records', full: 'Full' } },
  finance: { label: 'Finance', phase: 4, options: { none: 'No access', full: 'Full' } },
}

/** Draft default matrix from the master prompt, section 3. */
export const DEFAULT_ROLE_PERMISSIONS: Record<Role, PermissionMap> = {
  owner: {
    calculator: 'full',
    orders: 'full',
    design: 'full',
    production: 'full',
    installation: 'full',
    pricing: 'full',
    discount: 'full',
    inventory: 'full',
    material_cost: 'full',
    staff: 'full',
    finance: 'full',
  },
  admin: {
    calculator: 'use',
    orders: 'manage',
    design: 'manage',
    production: 'view',
    installation: 'manage',
    pricing: 'manage',
    discount: 'none', // A7 open: no discount right unless Owner turns it on per user
    inventory: 'manage',
    material_cost: 'none',
    staff: 'limited',
    finance: 'none',
  },
  designer: {
    calculator: 'use',
    orders: 'use',
    design: 'manage',
    production: 'view',
    installation: 'view',
    pricing: 'none',
    discount: 'none',
    inventory: 'view',
    material_cost: 'none',
    staff: 'limited',
    finance: 'none',
  },
  production: {
    calculator: 'none',
    orders: 'limited',
    design: 'view',
    production: 'use',
    installation: 'use',
    pricing: 'none',
    discount: 'none',
    inventory: 'limited',
    material_cost: 'none',
    staff: 'limited',
    finance: 'none',
  },
}

/**
 * Confirmed business rules that a settings change can never override.
 * Returns the highest level a role may hold for a module.
 *  - Material Cost and Finance are Owner only (sections 6 and 8).
 *  - Production never sees selling price, cost, margin or payment (section 3).
 *  - Selling price and payment are Owner and Admin only (Owner decision, 21 Dec 2026).
 *  - Only Admin can be given a discount allowance, and only by the Owner (section 3).
 *  - Non-owners can use the calculator but not edit formulas, costs or margins (section 3).
 */
export function roleCap(role: Role, module: Module): Level {
  if (role === 'owner') return 'full'
  if (module === 'material_cost' || module === 'finance') return 'none'
  if (module === 'calculator') return 'use'
  if (module === 'discount') return role === 'admin' ? 'use' : 'none'
  if (module === 'pricing') return role === 'admin' ? 'manage' : 'none'
  return 'manage'
}

const minLevel = (a: Level, b: Level): Level => (levelRank(a) <= levelRank(b) ? a : b)

export function effectivePermissions(
  role: Role,
  active: boolean,
  roleDefaults: Partial<Record<Module, Level>>,
  overrides: Partial<Record<Module, Level>>,
): PermissionMap {
  const out = {} as PermissionMap
  for (const m of MODULES) {
    if (!active) {
      out[m] = 'none'
      continue
    }
    if (role === 'owner') {
      out[m] = 'full'
      continue
    }
    const base = overrides[m] ?? roleDefaults[m] ?? DEFAULT_ROLE_PERMISSIONS[role][m]
    out[m] = minLevel(base, roleCap(role, m))
  }
  return out
}

export const can = (perms: PermissionMap | null | undefined, module: Module, min: Level): boolean =>
  !!perms && levelRank(perms[module]) >= levelRank(min)
