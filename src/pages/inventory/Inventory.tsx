import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMe } from '../../auth/AuthContext'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox, Loading, PageHeader } from '@/components/app'
import { api } from '../../data/api'
import { formatDateTime } from '../../lib/format'
import { categoryLabel, isLowStock, MATERIAL_CATEGORIES, MOVEMENT_LABELS, type Material, type MaterialInput, type MovementKind, type StockMovement } from '../../lib/inventory'
import { can } from '../../lib/permissions'
import { useAction, useAsync } from '../../lib/useAsync'
import { isOpen } from '../../lib/workflow'

const qtyText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''))

export default function InventoryPage() {
  const me = useMe()
  const canManage = can(me.permissions, 'inventory', 'manage')
  const canUse = can(me.permissions, 'inventory', 'limited')
  const [showInactive, setShowInactive] = useState(false)
  const { data: materials, error, loading, reload } = useAsync(() => api.listMaterials(showInactive), [showInactive])
  const { data: moves, reload: reloadMoves } = useAsync(() => api.listStockMovements({ limit: 30 }), [])
  const [cat, setCat] = useState<string>('all')
  const [q, setQ] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [move, setMove] = useState<{ kind: MovementKind; material?: Material } | null>(null)
  const [edit, setEdit] = useState<MaterialInput | null>(null)
  const [open, setOpen] = useState<Material | null>(null)

  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (materials ?? [])
      .filter((m) => cat === 'all' || m.category === cat)
      .filter((m) => !lowOnly || isLowStock(m))
      .filter((m) => !s || m.name.toLowerCase().includes(s) || m.code.toLowerCase().includes(s))
  }, [materials, cat, q, lowOnly])
  const lowCount = (materials ?? []).filter(isLowStock).length
  const done = () => {
    void reload()
    void reloadMoves()
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Inventory"
        subtitle="Stock on hand, usage and low-stock alerts. No purchase costs are shown here."
        action={
          <div className="flex flex-wrap gap-2">
            {canUse && <Button onClick={() => setMove({ kind: 'used' })}>− Use stock</Button>}
            {canManage && <Button variant="dark" onClick={() => setMove({ kind: 'received' })}>+ Stock received</Button>}
            {canManage && <Button variant="outline" onClick={() => setEdit({ code: '', name: '', category: 'boards', unit: 'pc', low_stock_level: 0, notes: '' })}>Add material</Button>}
          </div>
        }
      />
      <ErrorBox error={error} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <button onClick={() => setLowOnly(!lowOnly)} className={`rounded-2xl p-4 text-left ${lowCount ? 'bg-red-600 text-white' : 'bg-card'} ${lowOnly ? 'ring-4 ring-brand' : ''}`}>
          <div className="text-3xl font-semibold">{lowCount}</div>
          <div className="text-sm">Low stock {lowOnly ? '(showing)' : ''}</div>
        </button>
        <div className="rounded-2xl bg-card p-4">
          <div className="text-3xl font-semibold">{(materials ?? []).filter((m) => m.active).length}</div>
          <div className="text-sm text-foreground/60">Active materials</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[{ key: 'all', label: 'All' }, ...MATERIAL_CATEGORIES].map((c) => (
          <button key={c.key} onClick={() => setCat(c.key)} className={`whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-medium ${cat === c.key ? 'bg-ink text-white dark:bg-foreground dark:text-background' : 'bg-card text-foreground/70'}`}>
            {c.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Input className="max-w-xs" placeholder="Search name or code" value={q} onChange={(e) => setQ(e.target.value)} />
        {canManage && (
          <Label className="min-h-11 gap-3 font-normal"><Switch checked={showInactive} onCheckedChange={setShowInactive} />Show inactive</Label>
        )}
      </div>

      <Card><CardContent>
        {loading && !materials ? <Loading /> : list.length === 0 ? <Empty><EmptyDescription>No materials found.</EmptyDescription></Empty> : (
          <div className="divide-y divide-foreground/5">
            {list.map((m) => (
              <button key={m.id} onClick={() => setOpen(m)} className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left hover:bg-foreground/[0.02]">
                <div className="min-w-0">
                  <div className="font-semibold">
                    {m.name} {!m.active && <Badge variant="zinc">Inactive</Badge>}
                  </div>
                  <div className="text-xs text-foreground/50">
                    {m.code && <span className="font-mono">{m.code} · </span>}
                    {categoryLabel(m.category)}
                    {m.low_stock_level > 0 && ` · alert at ${qtyText(m.low_stock_level)} ${m.unit}`}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {isLowStock(m) && <Badge variant="red">Low stock</Badge>}
                  <span className="text-lg font-semibold">{qtyText(m.on_hand)}</span>
                  <span className="text-sm text-foreground/60">{m.unit}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </CardContent></Card>

      <Card><CardHeader><CardTitle>Recent stock movements</CardTitle></CardHeader><CardContent>
        <MovementList moves={moves ?? []} />
      </CardContent></Card>

      {move && <MovementModal kind={move.kind} material={move.material} materials={(materials ?? []).filter((m) => m.active || move.kind === 'adjusted')} onClose={() => setMove(null)} onDone={done} />}
      {edit && <MaterialModal value={edit} onClose={() => setEdit(null)} onDone={done} />}
      {open && (
        <MaterialDetail
          m={open}
          canManage={canManage}
          canUse={canUse}
          onClose={() => setOpen(null)}
          onMove={(kind) => { setMove({ kind, material: open }); setOpen(null) }}
          onEdit={() => { setEdit({ ...open }); setOpen(null) }}
        />
      )}
    </div>
  )
}

export function MovementList({ moves, showMaterial = true }: { moves: StockMovement[]; showMaterial?: boolean }) {
  if (!moves.length) return <Empty><EmptyDescription>No stock movements yet.</EmptyDescription></Empty>
  return (
    <div className="divide-y divide-foreground/5 text-sm">
      {moves.map((x) => (
        <div key={x.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
          <div className="min-w-0">
            <div>
              <span className="font-semibold">{MOVEMENT_LABELS[x.kind]}</span>
              {showMaterial && <> · {x.material_name}</>}
              {x.order_id && (x.order_no ? <> · <Link className="font-mono underline" to={`/orders/${x.order_id}`}>{x.order_no}</Link></> : ' · order')}
            </div>
            <div className="text-xs text-foreground/50">
              {x.created_by_name} · {formatDateTime(x.created_at)}
              {x.note && ` · ${x.note}`}
            </div>
          </div>
          <div className="text-right">
            <div className={`font-semibold ${x.qty < 0 ? 'text-red-700' : 'text-green-700'}`}>{x.qty > 0 ? '+' : ''}{qtyText(x.qty)} {x.unit}</div>
            <div className="text-xs text-foreground/50">balance {qtyText(x.balance_after)}</div>
          </div>
        </div>
      ))}
    </div>
  )
}

function MaterialDetail({ m, canManage, canUse, onClose, onMove, onEdit }: { m: Material; canManage: boolean; canUse: boolean; onClose: () => void; onMove: (k: MovementKind) => void; onEdit: () => void }) {
  const { data, loading } = useAsync(() => api.listStockMovements({ materialId: m.id, limit: 50 }), [m.id])
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}><DialogContent><DialogHeader><DialogTitle>{m.name}</DialogTitle></DialogHeader>
      <div className="space-y-4">
        <div className="flex items-end justify-between">
          <div>
            <div className="text-xs font-semibold text-foreground/50">On hand</div>
            <div className="text-3xl font-semibold">{qtyText(m.on_hand)} <span className="text-base font-medium text-foreground/60">{m.unit}</span></div>
          </div>
          {isLowStock(m) && <Badge variant="red">Low stock</Badge>}
        </div>
        {m.notes && <p className="text-sm text-foreground/60">{m.notes}</p>}
        <div className="flex flex-wrap gap-2">
          {canUse && m.active && <Button onClick={() => onMove('used')}>− Use</Button>}
          {canManage && m.active && <Button variant="dark" onClick={() => onMove('received')}>+ Received</Button>}
          {canManage && <Button variant="outline" onClick={() => onMove('adjusted')}>Adjust</Button>}
          {canManage && <Button variant="ghost" onClick={onEdit}>Edit</Button>}
        </div>
        {loading ? <Loading /> : <MovementList moves={data ?? []} showMaterial={false} />}
      </div>
    </DialogContent></Dialog>
  )
}

export function MovementModal({ kind, material, materials, orderId, onClose, onDone }: { kind: MovementKind; material?: Material; materials: Material[]; orderId?: string; onClose: () => void; onDone: () => void }) {
  const [materialId, setMaterialId] = useState(material?.id ?? '')
  const [qty, setQty] = useState('')
  const [order, setOrder] = useState(orderId ?? '')
  const [note, setNote] = useState('')
  const act = useAction()
  const { data: orders } = useAsync(() => (kind === 'used' && !orderId ? api.listOrders() : Promise.resolve([])), [kind, orderId], false)
  const m = materials.find((x) => x.id === materialId)
  const title = kind === 'used' ? 'Record stock used' : kind === 'received' ? 'Record stock received' : 'Stock adjustment'
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}><DialogContent><DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          void act.run(() => api.recordStockMovement(materialId, kind, Number(qty), kind === 'used' ? order || null : null, note)).then((ok) => {
            if (ok) {
              onDone()
              onClose()
            }
          })
        }}
      >
        <Field label="Material">
          <NativeSelect value={materialId} onChange={(e) => setMaterialId(e.target.value)} required>
            <option value="">Choose…</option>
            {MATERIAL_CATEGORIES.map((c) => (
              <optgroup key={c.key} label={c.label}>
                {materials.filter((x) => x.category === c.key).map((x) => (
                  <option key={x.id} value={x.id}>{x.name} ({qtyText(x.on_hand)} {x.unit})</option>
                ))}
              </optgroup>
            ))}
          </NativeSelect>
        </Field>
        <Field label={`Quantity${m ? ` (${m.unit})` : ''}`} hint={kind === 'adjusted' ? 'Use a minus sign to reduce stock, e.g. -2 for damaged sheets.' : undefined}>
          <Input type="number" inputMode="decimal" step="any" value={qty} onChange={(e) => setQty(e.target.value)} required />
        </Field>
        {kind === 'used' && !orderId && (
          <Field label="For order (optional)" hint="Links the usage to the job. Only orders you can see are listed.">
            <NativeSelect value={order} onChange={(e) => setOrder(e.target.value)}>
              <option value="">No order (general use)</option>
              {(orders ?? []).filter((o) => isOpen(o.status)).map((o) => (
                <option key={o.id} value={o.id}>{o.order_no} · {o.title}</option>
              ))}
            </NativeSelect>
          </Field>
        )}
        <Field label={kind === 'adjusted' ? 'Reason (required)' : 'Note'}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} required={kind === 'adjusted'} placeholder={kind === 'received' ? 'e.g. supplier delivery order no.' : ''} />
        </Field>
        <ErrorBox error={act.error} />
        <div className="flex gap-2">
          <Button busy={act.busy} disabled={!materialId || !qty}>Save</Button>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </DialogContent></Dialog>
  )
}

function MaterialModal({ value, onClose, onDone }: { value: MaterialInput; onClose: () => void; onDone: () => void }) {
  const [m, setM] = useState(value)
  const act = useAction()
  const set = (p: Partial<MaterialInput>) => setM({ ...m, ...p })
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}><DialogContent><DialogHeader><DialogTitle>{m.id ? 'Edit material' : 'Add material'}</DialogTitle></DialogHeader>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          void act.run(() => api.saveMaterial(m)).then((ok) => {
            if (ok) {
              onDone()
              onClose()
            }
          })
        }}
      >
        <Field label="Name"><Input value={m.name} onChange={(e) => set({ name: e.target.value })} required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Code (optional)"><Input value={m.code} onChange={(e) => set({ code: e.target.value })} /></Field>
          <Field label="Category">
            <NativeSelect value={m.category} onChange={(e) => set({ category: e.target.value as MaterialInput['category'] })}>
              {MATERIAL_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Unit" hint="e.g. sheet, sqft, roll, pc"><Input value={m.unit} onChange={(e) => set({ unit: e.target.value })} required /></Field>
          <Field label="Low-stock alert at" hint="0 = no alert"><Input type="number" step="any" min={0} value={m.low_stock_level} onChange={(e) => set({ low_stock_level: Number(e.target.value) })} /></Field>
        </div>
        <Field label="Notes"><Textarea value={m.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
        {m.id && (
          <Label className="min-h-11 gap-3 font-normal"><Switch checked={m.active !== false} onCheckedChange={(v) => set({ active: v })} />Active</Label>
        )}
        {!m.id && <p className="text-xs text-foreground/50">New materials start at 0. Record the opening stock with “Stock received”.</p>}
        <ErrorBox error={act.error} />
        <div className="flex gap-2">
          <Button busy={act.busy}>Save</Button>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </DialogContent></Dialog>
  )
}
