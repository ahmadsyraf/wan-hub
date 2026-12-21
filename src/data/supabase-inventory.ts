// Supabase backend for Phase 2 (Inventory, Material Cost). Rules are enforced in SQL migration 0006;
// this file only calls the tables (RLS) and functions. Not yet run against a live Supabase project.

import type { Material, MaterialCost, MaterialCostOverview, MaterialInput, MovementFilter, MovementKind, PriceMode, StockMovement } from '../lib/inventory'
import { ApiError, type InventoryApi } from './contract'
import type { SupabaseApi } from './supabase'

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new ApiError(res.error.message)
  return res.data
}

type MovementRow = Omit<StockMovement, 'material_name' | 'unit' | 'order_no' | 'created_by_name'> & {
  materials: { name: string; unit: string } | null
  orders: { order_no: string } | null
}

export const supabaseInventory: InventoryApi & ThisType<SupabaseApi> = {
  async listMaterials(this: SupabaseApi, includeInactive = false) {
    let q = this.sb.from('materials').select('*').order('category').order('name')
    if (!includeInactive) q = q.eq('active', true)
    return (check(await q) as Material[]).map((m) => ({ ...m, on_hand: Number(m.on_hand), low_stock_level: Number(m.low_stock_level) }))
  },

  async saveMaterial(this: SupabaseApi, m: MaterialInput) {
    return check(await this.sb.rpc('save_material', { p: m })) as string
  },

  async recordStockMovement(this: SupabaseApi, materialId: string, kind: MovementKind, qty: number, orderId?: string | null, note = '') {
    check(await this.sb.rpc('record_stock_movement', { p_material: materialId, p_kind: kind, p_qty: qty, p_order: orderId ?? null, p_note: note }))
  },

  async listStockMovements(this: SupabaseApi, f: MovementFilter = {}) {
    let q = this.sb.from('stock_movements').select('*, materials(name, unit), orders(order_no)').order('created_at', { ascending: false }).limit(f.limit ?? 200)
    if (f.materialId) q = q.eq('material_id', f.materialId)
    if (f.orderId) q = q.eq('order_id', f.orderId)
    const rows = check(await q) as MovementRow[]
    const names = new Map((await this.listStaffNames()).map((s) => [s.id, s.full_name]))
    return rows.map(({ materials, orders, ...r }) => ({
      ...r,
      qty: Number(r.qty),
      balance_after: Number(r.balance_after),
      material_name: materials?.name ?? '?',
      unit: materials?.unit ?? '',
      order_no: orders?.order_no ?? null, // null when the user cannot see that order (RLS)
      created_by_name: names.get(r.created_by) ?? 'Unknown',
    }))
  },

  async getMaterialCostOverview(this: SupabaseApi) {
    return check(await this.sb.rpc('get_material_cost_overview')) as MaterialCostOverview[]
  },

  async listMaterialCosts(this: SupabaseApi, materialId: string) {
    return check(
      await this.sb.from('material_costs').select('*').eq('material_id', materialId).order('effective_from', { ascending: false }).order('created_at', { ascending: false }),
    ) as MaterialCost[]
  },

  async addMaterialCost(this: SupabaseApi, materialId: string, supplier: string, unitCost: number, effectiveFrom: string | null, note: string) {
    check(await this.sb.rpc('add_material_cost', { p_material: materialId, p_supplier: supplier, p_unit_cost: unitCost, p_from: effectiveFrom, p_note: note }))
  },

  async setMaterialPriceRule(this: SupabaseApi, materialId: string, mode: PriceMode | null, value: number | null) {
    check(await this.sb.rpc('set_material_price_rule', { p_material: materialId, p_mode: mode, p_value: value }))
  },
}
