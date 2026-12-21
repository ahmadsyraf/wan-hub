// DEMO backend for Phase 2 (Inventory, Material Cost). Same rules as SQL migration 0006.
// MOCK data only. Not secure: see demo.ts.

import { can } from '../lib/permissions'
import {
  applyMovement,
  sellingFromRule,
  type Material,
  type MaterialCost,
  type MaterialCostOverview,
  type MaterialInput,
  type MovementFilter,
  type MovementKind,
  type PriceMode,
  type StockMovement,
} from '../lib/inventory'
import { ApiError, type InventoryApi } from './contract'
import type { DemoApi } from './demo'

export interface InventoryTables {
  materials: Material[]
  stock_movements: Omit<StockMovement, 'material_name' | 'unit' | 'order_no' | 'created_by_name'>[]
  material_costs: MaterialCost[]
  material_price_rules: { material_id: string; mode: PriceMode; fixed_price: number | null; markup_pct: number | null }[]
  stock_movement_costs: { movement_id: string; unit_cost: number | null; amount: number | null }[]
}

export const emptyInventory = (): InventoryTables => ({ materials: [], stock_movements: [], material_costs: [], material_price_rules: [], stock_movement_costs: [] })

const now = () => new Date().toISOString()
const klToday = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/** Current unit cost on a day (latest effective_from on or before it). */
export function unitCostOn(t: Pick<InventoryTables, 'material_costs'>, materialId: string, day = klToday()): number | null {
  const rows = t.material_costs
    .filter((c) => c.material_id === materialId && c.effective_from <= day)
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from) || b.created_at.localeCompare(a.created_at))
  return rows[0]?.unit_cost ?? null
}

function requireMaterialCost(this: DemoApi) {
  const c = this.ctx()
  if (!can(c.perms, 'material_cost', 'full')) throw new ApiError('Only the Owner can manage material costs')
  return c
}

export const demoInventory: InventoryApi & ThisType<DemoApi> = {
  async listMaterials(this: DemoApi, includeInactive = false) {
    const { db, perms } = this.ctx()
    if (!can(perms, 'inventory', 'view')) throw new ApiError('No access to inventory')
    return clone(db.materials.filter((m) => includeInactive || m.active).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)))
  },

  async saveMaterial(this: DemoApi, m: MaterialInput) {
    const { db, me, perms } = this.ctx()
    if (!can(perms, 'inventory', 'manage')) throw new ApiError('You cannot edit materials')
    if (!m.name.trim()) throw new ApiError('Material name is required')
    if (m.low_stock_level < 0) throw new ApiError('Low-stock level cannot be negative')
    const code = m.code.trim()
    if (code && db.materials.some((x) => x.id !== m.id && x.code.toLowerCase() === code.toLowerCase())) throw new ApiError('This code is already used')
    if (m.id) {
      const ex = db.materials.find((x) => x.id === m.id)
      if (!ex) throw new ApiError('Material not found')
      const before = clone(ex)
      Object.assign(ex, { code, name: m.name.trim(), category: m.category, unit: m.unit.trim() || ex.unit, low_stock_level: m.low_stock_level, notes: m.notes, active: m.active ?? ex.active, updated_at: now() })
      this.audit(db, me, 'UPDATE', 'materials', ex.id, before, ex)
      this.save(db)
      return ex.id
    }
    const nm: Material = { id: crypto.randomUUID(), code, name: m.name.trim(), category: m.category, unit: m.unit.trim() || 'pc', low_stock_level: m.low_stock_level, on_hand: 0, active: true, notes: m.notes, created_at: now(), updated_at: now() }
    db.materials.push(nm)
    this.audit(db, me, 'INSERT', 'materials', nm.id, null, nm)
    this.save(db)
    return nm.id
  },

  async recordStockMovement(this: DemoApi, materialId: string, kind: MovementKind, qty: number, orderId?: string | null, note = '') {
    const { db, me, perms } = this.ctx()
    if (kind === 'used' ? !can(perms, 'inventory', 'limited') : !can(perms, 'inventory', 'manage'))
      throw new ApiError(kind === 'used' ? 'You cannot record stock usage' : 'Only inventory managers can record stock received or adjustments')
    if (kind === 'adjusted' && !note.trim()) throw new ApiError('A reason is required for an adjustment')
    const order = orderId ? this.getVisible(db, me, perms, orderId) : null
    const m = db.materials.find((x) => x.id === materialId)
    if (!m) throw new ApiError('Material not found')
    if (!m.active && kind !== 'adjusted') throw new ApiError('This material is no longer active')
    const r = applyMovement(m.on_hand, kind, qty, m.unit)
    if (typeof r === 'string') throw new ApiError(r)
    m.on_hand = r.balance
    m.updated_at = now()
    const mv = { id: crypto.randomUUID(), material_id: m.id, kind, qty: r.delta, balance_after: r.balance, order_id: kind === 'used' ? (order?.id ?? null) : null, note: note.trim(), created_by: me.id, created_at: now() }
    db.stock_movements.push(mv)
    this.audit(db, me, 'INSERT', 'stock_movements', mv.id, null, mv)
    if (kind === 'used') {
      const c = unitCostOn(db, m.id)
      db.stock_movement_costs.push({ movement_id: mv.id, unit_cost: c, amount: c == null ? null : Math.round(c * qty * 100) / 100 })
      if (order) {
        this.event(db, me, order.id, { kind: 'update', note: `Material used: ${qty} ${m.unit} ${m.name}` })
        this.touch(order)
      }
    }
    this.save(db)
  },

  async listStockMovements(this: DemoApi, f: MovementFilter = {}) {
    const { db, me, perms } = this.ctx()
    const inv = can(perms, 'inventory', 'view')
    if (!inv && !f.orderId) throw new ApiError('No access to inventory')
    if (f.orderId) this.getVisible(db, me, perms, f.orderId)
    const name = (id: string) => db.users.find((u) => u.id === id)?.full_name ?? 'Unknown'
    return db.stock_movements
      .filter((x) => (!f.materialId || x.material_id === f.materialId) && (!f.orderId || x.order_id === f.orderId))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, f.limit ?? 200)
      .map((x) => {
        const m = db.materials.find((y) => y.id === x.material_id)
        return { ...x, material_name: m?.name ?? '?', unit: m?.unit ?? '', order_no: db.orders.find((o) => o.id === x.order_id)?.order_no ?? null, created_by_name: name(x.created_by) }
      })
  },

  async getMaterialCostOverview(this: DemoApi): Promise<MaterialCostOverview[]> {
    const { db } = requireMaterialCost.call(this)
    const day = klToday()
    return db.materials.map((m) => {
      const cur = db.material_costs
        .filter((c) => c.material_id === m.id && c.effective_from <= day)
        .sort((a, b) => b.effective_from.localeCompare(a.effective_from) || b.created_at.localeCompare(a.created_at))[0]
      const rule = db.material_price_rules.find((r) => r.material_id === m.id)
      const unit_cost = cur?.unit_cost ?? null
      return {
        material_id: m.id,
        unit_cost,
        supplier: cur?.supplier ?? null,
        effective_from: cur?.effective_from ?? null,
        mode: rule?.mode ?? null,
        fixed_price: rule?.fixed_price ?? null,
        markup_pct: rule?.markup_pct ?? null,
        ...sellingFromRule(unit_cost, rule?.mode ?? null, rule?.fixed_price ?? null, rule?.markup_pct ?? null),
      }
    })
  },

  async listMaterialCosts(this: DemoApi, materialId: string) {
    const { db } = requireMaterialCost.call(this)
    return clone(db.material_costs.filter((c) => c.material_id === materialId).sort((a, b) => b.effective_from.localeCompare(a.effective_from) || b.created_at.localeCompare(a.created_at)))
  },

  async addMaterialCost(this: DemoApi, materialId: string, supplier: string, unitCost: number, effectiveFrom: string | null, note: string) {
    const { db, me } = requireMaterialCost.call(this)
    if (!(unitCost >= 0)) throw new ApiError('Cost must be zero or more')
    if (!db.materials.some((m) => m.id === materialId)) throw new ApiError('Material not found')
    const c: MaterialCost = { id: crypto.randomUUID(), material_id: materialId, supplier: supplier.trim(), unit_cost: unitCost, effective_from: effectiveFrom || klToday(), note: note.trim(), created_at: now() }
    db.material_costs.push(c)
    this.audit(db, me, 'INSERT', 'material_costs', c.id, null, c)
    this.save(db)
  },

  async setMaterialPriceRule(this: DemoApi, materialId: string, mode: PriceMode | null, value: number | null) {
    const { db, me } = requireMaterialCost.call(this)
    const i = db.material_price_rules.findIndex((r) => r.material_id === materialId)
    const before = i >= 0 ? clone(db.material_price_rules[i]) : null
    if (i >= 0) db.material_price_rules.splice(i, 1)
    if (mode) {
      if (value == null || !(value >= 0)) throw new ApiError('Value must be zero or more')
      db.material_price_rules.push({ material_id: materialId, mode, fixed_price: mode === 'fixed' ? value : null, markup_pct: mode === 'markup' ? value : null })
    }
    this.audit(db, me, mode ? (before ? 'UPDATE' : 'INSERT') : 'DELETE', 'material_price_rules', materialId, before, mode ? { material_id: materialId, mode, value } : null)
    this.save(db)
  },
}
