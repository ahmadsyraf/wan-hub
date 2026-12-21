import { describe, expect, it } from 'vitest'
import { freshApi, login } from './helpers'
import { applyMovement, isLowStock, sellingFromRule } from '../lib/inventory'

describe('inventory rules', () => {
  it('stock can never go below zero; adjustments may be negative', () => {
    expect(applyMovement(5, 'used', 6, 'pc')).toMatch(/Not enough stock/)
    expect(applyMovement(5, 'used', 5, 'pc')).toEqual({ delta: -5, balance: 0 })
    expect(applyMovement(5, 'adjusted', -2, 'pc')).toEqual({ delta: -2, balance: 3 })
    expect(applyMovement(5, 'received', -2, 'pc')).toMatch(/more than zero/)
  })
  it('low stock and selling rule maths', () => {
    expect(isLowStock({ on_hand: 3, low_stock_level: 3, active: true })).toBe(true)
    expect(isLowStock({ on_hand: 3, low_stock_level: 0, active: true })).toBe(false)
    expect(sellingFromRule(100, 'markup', null, 50)).toEqual({ selling_price: 150, margin_pct: 33.3 })
    expect(sellingFromRule(null, 'fixed', 10, null)).toEqual({ selling_price: 10, margin_pct: null })
  })
})

describe('demo inventory and material cost', () => {
  it('production records usage on an assigned job without ever seeing costs', async () => {
    const api = freshApi()
    await login(api, 'production1')
    const mats = await api.listMaterials()
    expect(mats.length).toBeGreaterThan(0)
    expect(JSON.stringify(mats)).not.toMatch(/cost|supplier/i)
    const order = (await api.listOrders())[0]
    const m = mats.find((x) => x.on_hand >= 1)!
    await api.recordStockMovement(m.id, 'used', 1, order.id)
    expect((await api.listMaterials()).find((x) => x.id === m.id)!.on_hand).toBe(m.on_hand - 1)
    expect((await api.listStockMovements({ orderId: order.id })).some((x) => x.material_id === m.id)).toBe(true)
    await expect(api.recordStockMovement(m.id, 'received', 1)).rejects.toThrow(/managers/)
    await expect(api.recordStockMovement(m.id, 'used', 99999)).rejects.toThrow(/Not enough stock/)
    await expect(api.getMaterialCostOverview()).rejects.toThrow(/Owner/)
    await expect(api.listMaterialCosts(m.id)).rejects.toThrow(/Owner/)
  })

  it('admin manages stock but not costs; owner sees costs and history', async () => {
    const api = freshApi()
    await login(api, 'admin')
    const id = await api.saveMaterial({ code: 'T1', name: 'Test sheet', category: 'boards', unit: 'sheet', low_stock_level: 2, notes: '' })
    await api.recordStockMovement(id, 'received', 5)
    await expect(api.recordStockMovement(id, 'adjusted', -1, null, '')).rejects.toThrow(/reason/)
    await api.recordStockMovement(id, 'adjusted', -1, null, 'damaged')
    expect((await api.listMaterials()).find((x) => x.id === id)!.on_hand).toBe(4)
    await expect(api.addMaterialCost(id, 'S', 10, null, '')).rejects.toThrow(/Owner/)
    await login(api, 'owner')
    await api.addMaterialCost(id, 'Supplier', 10, null, '')
    await api.setMaterialPriceRule(id, 'markup', 100)
    const ov = (await api.getMaterialCostOverview()).find((x) => x.material_id === id)!
    expect(ov).toMatchObject({ unit_cost: 10, selling_price: 20, margin_pct: 50 })
    expect((await api.listAudit()).some((a) => a.table_name === 'material_costs')).toBe(true)
  })
})
