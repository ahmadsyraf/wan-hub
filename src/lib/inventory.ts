// Phase 2: Inventory and Material Cost types and pure helpers (mirrored in SQL migration 0006).

export const MATERIAL_CATEGORIES = [
  { key: 'boards', label: 'Boards Material' },
  { key: 'finishing', label: 'Finishing Items' },
  { key: 'printing', label: 'Printing Items' },
  { key: 'hardware', label: 'Hardware Items' },
] as const
export type MaterialCategory = (typeof MATERIAL_CATEGORIES)[number]['key']
export const categoryLabel = (k: string) => MATERIAL_CATEGORIES.find((c) => c.key === k)?.label ?? k

/** Visible to everyone with Inventory access. Never carries a cost. */
export interface Material {
  id: string
  code: string
  name: string
  category: MaterialCategory
  unit: string
  low_stock_level: number
  on_hand: number
  active: boolean
  notes: string
  created_at: string
  updated_at: string
}

export type MaterialInput = Pick<Material, 'code' | 'name' | 'category' | 'unit' | 'low_stock_level' | 'notes'> & { id?: string; active?: boolean }

export type MovementKind = 'received' | 'used' | 'adjusted'
export const MOVEMENT_LABELS: Record<MovementKind, string> = { received: 'Stock received', used: 'Used', adjusted: 'Adjustment' }

export interface StockMovement {
  id: string
  material_id: string
  material_name: string
  unit: string
  kind: MovementKind
  qty: number // signed
  balance_after: number
  order_id: string | null
  order_no: string | null
  note: string
  created_by: string
  created_by_name: string
  created_at: string
}

export interface MovementFilter {
  materialId?: string
  orderId?: string
  limit?: number
}

// ---------- Owner only ----------
export interface MaterialCost {
  id: string
  material_id: string
  supplier: string
  unit_cost: number
  effective_from: string // YYYY-MM-DD
  note: string
  created_at: string
}

export type PriceMode = 'fixed' | 'markup'

export interface MaterialCostOverview {
  material_id: string
  unit_cost: number | null
  supplier: string | null
  effective_from: string | null
  mode: PriceMode | null
  fixed_price: number | null
  markup_pct: number | null
  selling_price: number | null
  margin_pct: number | null
}

export const isLowStock = (m: Pick<Material, 'on_hand' | 'low_stock_level' | 'active'>) => m.active && m.low_stock_level > 0 && m.on_hand <= m.low_stock_level

/** Same maths as get_material_cost_overview() in SQL. */
export function sellingFromRule(unitCost: number | null, mode: PriceMode | null, fixed: number | null, markup: number | null) {
  const sp = mode === 'fixed' ? fixed : mode === 'markup' && unitCost != null && markup != null ? Math.round(unitCost * (1 + markup / 100) * 100) / 100 : null
  const margin = sp != null && sp > 0 && unitCost != null ? Math.round(((sp - unitCost) / sp) * 1000) / 10 : null
  return { selling_price: sp, margin_pct: margin }
}

/** Returns the new balance or an error message (stock can never go below zero: proposed rule). */
export function applyMovement(onHand: number, kind: MovementKind, qty: number, unit: string): { delta: number; balance: number } | string {
  if (!qty || !Number.isFinite(qty)) return 'Quantity must not be zero'
  if (kind !== 'adjusted' && qty < 0) return 'Quantity must be more than zero'
  const delta = kind === 'used' ? -qty : qty
  const balance = Math.round((onHand + delta) * 1000) / 1000
  if (balance < 0) return `Not enough stock: ${onHand} ${unit} available. Ask an Admin to record stock received or an adjustment first.`
  return { delta, balance }
}
