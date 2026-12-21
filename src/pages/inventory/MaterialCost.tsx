// Owner only. The database refuses every call here for anyone else (role_cap: material_cost).
import { DatePicker } from '../../components/DatePicker'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox, Loading, PageHeader } from '@/components/app'
import { api } from '../../data/api'
import { formatDate, formatRM } from '../../lib/format'
import { categoryLabel, sellingFromRule, type Material, type MaterialCostOverview, type PriceMode } from '../../lib/inventory'
import { useAction, useAsync } from '../../lib/useAsync'

export default function MaterialCostPage() {
  const { data: materials, error: e1, loading } = useAsync(() => api.listMaterials(true), [])
  const { data: overview, error: e2, reload } = useAsync(() => api.getMaterialCostOverview(), [])
  const [open, setOpen] = useState<Material | null>(null)
  const ov = new Map((overview ?? []).map((o) => [o.material_id, o]))
  const stockValue = (materials ?? []).reduce((sum, m) => sum + (ov.get(m.id)?.unit_cost ?? 0) * m.on_hand, 0)
  const noCost = (materials ?? []).filter((m) => m.active && ov.get(m.id)?.unit_cost == null).length

  return (
    <div className="space-y-4">
      <PageHeader title="Material Cost" subtitle="Owner only · supplier prices, cost history, selling rule and margin" />
      <ErrorBox error={e1 ?? e2} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-2xl bg-ink p-4 text-white">
          <div className="text-2xl font-bold text-brand">{formatRM(stockValue)}</div>
          <div className="text-sm">Stock value at current cost</div>
        </div>
        <div className={`rounded-2xl p-4 ${noCost ? 'bg-brand/40' : 'bg-card'}`}>
          <div className="text-2xl font-bold">{noCost}</div>
          <div className="text-sm">Active materials with no cost yet</div>
        </div>
      </div>
      <p className="text-xs text-foreground/50">
        Selling rules here are for reference only. Orders and the calculator keep their own prices; nothing is changed automatically. Job costs use the cost on the day the material was used.
      </p>
      <Card><CardContent>
        {loading && !materials ? <Loading /> : !materials?.length ? <Empty><EmptyDescription>No materials yet. Add them in Inventory.</EmptyDescription></Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-foreground/50">
                  <th className="py-2">Material</th>
                  <th>Unit cost</th>
                  <th>Supplier</th>
                  <th>Selling rule</th>
                  <th>Selling price</th>
                  <th>Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/5">
                {materials.map((m) => {
                  const o = ov.get(m.id)
                  return (
                    <tr key={m.id} className="cursor-pointer hover:bg-foreground/[0.02]" onClick={() => setOpen(m)}>
                      <td className="py-2.5">
                        <div className="font-semibold">{m.name} {!m.active && <Badge variant="zinc">Inactive</Badge>}</div>
                        <div className="text-xs text-foreground/50">{categoryLabel(m.category)} · per {m.unit}</div>
                      </td>
                      <td>{o?.unit_cost != null ? formatRM(o.unit_cost) : <Badge variant="yellow">Not set</Badge>}</td>
                      <td className="text-foreground/70">{o?.supplier || '–'}</td>
                      <td>{ruleText(o)}</td>
                      <td>{formatRM(o?.selling_price)}</td>
                      <td>{o?.margin_pct != null ? <Badge variant={o.margin_pct < 0 ? 'red' : 'green'}>{o.margin_pct}%</Badge> : '–'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent></Card>
      {open && <CostModal m={open} o={ov.get(open.id)} onClose={() => setOpen(null)} onDone={reload} />}
    </div>
  )
}

const ruleText = (o?: MaterialCostOverview) => (!o?.mode ? '–' : o.mode === 'fixed' ? `Fixed ${formatRM(o.fixed_price)}` : `Markup ${o.markup_pct}%`)

function CostModal({ m, o, onClose, onDone }: { m: Material; o?: MaterialCostOverview; onClose: () => void; onDone: () => void }) {
  const { data: history, reload } = useAsync(() => api.listMaterialCosts(m.id), [m.id])
  const [supplier, setSupplier] = useState(o?.supplier ?? '')
  const [cost, setCost] = useState('')
  const [from, setFrom] = useState('')
  const [note, setNote] = useState('')
  const [mode, setMode] = useState<PriceMode | ''>(o?.mode ?? '')
  const [value, setValue] = useState(String(o?.mode === 'fixed' ? (o.fixed_price ?? '') : o?.mode === 'markup' ? (o.markup_pct ?? '') : ''))
  const addAct = useAction()
  const ruleAct = useAction()
  const preview = sellingFromRule(o?.unit_cost ?? null, mode || null, mode === 'fixed' ? Number(value) : null, mode === 'markup' ? Number(value) : null)

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}><DialogContent><DialogHeader><DialogTitle>{m.name}</DialogTitle></DialogHeader>
      <div className="space-y-5">
        <section>
          <h3 className="mb-2 text-sm font-semibold">Add supplier price (per {m.unit})</h3>
          <form
            className="grid grid-cols-2 gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              void addAct.run(() => api.addMaterialCost(m.id, supplier, Number(cost), from || null, note)).then((ok) => {
                if (ok) {
                  setCost('')
                  setNote('')
                  void reload()
                  onDone()
                }
              })
            }}
          >
            <Field label="Unit cost (RM)"><Input type="number" step="0.0001" min={0} value={cost} onChange={(e) => setCost(e.target.value)} required /></Field>
            <Field label="Supplier"><Input value={supplier} onChange={(e) => setSupplier(e.target.value)} /></Field>
            <Field label="Effective from" hint="Empty = today"><DatePicker value={from} placeholder="Today" onChange={setFrom} /></Field>
            <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="col-span-2"><ErrorBox error={addAct.error} /></div>
            <div className="col-span-2"><Button busy={addAct.busy} disabled={cost === ''}>Add price</Button></div>
          </form>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold">Selling rule (reference)</h3>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Rule">
              <NativeSelect value={mode} onChange={(e) => setMode(e.target.value as PriceMode | '')}>
                <option value="">None</option>
                <option value="markup">Markup % on cost</option>
                <option value="fixed">Fixed selling price</option>
              </NativeSelect>
            </Field>
            {mode && <Field label={mode === 'markup' ? 'Markup %' : 'Price (RM)'}><Input type="number" step="any" min={0} value={value} onChange={(e) => setValue(e.target.value)} /></Field>}
          </div>
          {mode && value !== '' && (
            <p className="mt-2 text-sm text-foreground/70">
              Selling price {formatRM(preview.selling_price)} · margin {preview.margin_pct != null ? `${preview.margin_pct}%` : '– (no cost yet)'}
            </p>
          )}
          <div className="mt-2"><ErrorBox error={ruleAct.error} /></div>
          <Button className="mt-2" variant="dark" busy={ruleAct.busy} onClick={() => void ruleAct.run(() => api.setMaterialPriceRule(m.id, mode || null, mode ? Number(value) : null)).then((ok) => ok && onDone())}>
            Save rule
          </Button>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold">Cost history</h3>
          {!history?.length ? <Empty><EmptyDescription>No prices recorded.</EmptyDescription></Empty> : (
            <div className="divide-y divide-foreground/5 text-sm">
              {history.map((h) => (
                <div key={h.id} className="flex justify-between gap-2 py-2">
                  <div>
                    <div className="font-semibold">{formatRM(h.unit_cost)}</div>
                    <div className="text-xs text-foreground/50">{h.supplier || 'No supplier'}{h.note && ` · ${h.note}`}</div>
                  </div>
                  <div className="text-right text-xs text-foreground/60">from {formatDate(`${h.effective_from}T00:00:00+08:00`)}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </DialogContent></Dialog>
  )
}
