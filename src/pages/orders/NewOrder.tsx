import { ScheduleDateTime } from '../../components/ScheduleDateTime'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Field, ErrorBox, PageHeader } from '@/components/app'
import { api } from '../../data/api'
import { fromLocalInput } from '../../lib/format'
import { SIZE_UNITS, type Customer, type OrderItem, type Priority, type SizeUnit } from '../../lib/types'
import { useAction, useAsync } from '../../lib/useAsync'
import { activeOf } from '../../lib/lookups'

// Main category order from the existing calculator (master prompt section 4).
export const PRODUCT_CATEGORIES = ['Banner', 'Sticker', 'Board', 'Signboard', 'Other']

export type ItemDraft = Omit<OrderItem, 'id' | 'order_id'> & { id?: string }
export const emptyItem = (): ItemDraft => ({ product_category: 'Banner', product: '', specs: '', quantity: 1, unit: 'pc', width: null, height: null, size_unit: null, material: '' })

export function ItemsEditor({ items, onChange }: { items: ItemDraft[]; onChange: (i: ItemDraft[]) => void }) {
  const { data: lk } = useAsync(() => api.listLookups(), [], false)
  const cats = (lk ? activeOf(lk, 'product_category').map((o) => o.label) : PRODUCT_CATEGORIES)
  const set = (i: number, patch: Partial<ItemDraft>) => onChange(items.map((it, j) => (j === i ? { ...it, ...patch } : it)))
  return (
    <div className="space-y-3">
      {items.map((it, i) => (
        <div key={i} className="grid grid-cols-2 gap-2 rounded-xl bg-foreground/[0.03] p-3 sm:grid-cols-6">
          <Field label="Category">
            <NativeSelect value={it.product_category} onChange={(e) => set(i, { product_category: e.target.value })}>
              {[...cats, ...(cats.includes(it.product_category) ? [] : [it.product_category])].map((c) => <option key={c}>{c}</option>)}
            </NativeSelect>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Product">
              <Input value={it.product} placeholder="e.g. Banner tarpaulin" onChange={(e) => set(i, { product: e.target.value })} />
            </Field>
          </div>
          <Field label="Qty">
            <Input type="number" min={1} step="any" value={it.quantity} onChange={(e) => set(i, { quantity: Number(e.target.value) })} />
          </Field>
          <Field label="Unit">
            <Input value={it.unit} onChange={(e) => set(i, { unit: e.target.value })} />
          </Field>
          <div className="flex items-end">
            <Button type="button" variant="ghost" className="w-full text-red-600" disabled={items.length === 1} onClick={() => onChange(items.filter((_, j) => j !== i))}>
              Remove
            </Button>
          </div>
          <Field label="Width">
            <Input type="number" min={0} step="any" value={it.width ?? ''} onChange={(e) => set(i, { width: e.target.value ? Number(e.target.value) : null })} />
          </Field>
          <Field label="Height">
            <Input type="number" min={0} step="any" value={it.height ?? ''} onChange={(e) => set(i, { height: e.target.value ? Number(e.target.value) : null })} />
          </Field>
          <Field label="Size unit">
            <NativeSelect value={it.size_unit ?? ''} onChange={(e) => set(i, { size_unit: (e.target.value || null) as SizeUnit | null })}>
              <option value="">–</option>
              {SIZE_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </NativeSelect>
          </Field>
          <div className="col-span-2 sm:col-span-3">
            <Field label="Material">
              <Input value={it.material ?? ''} placeholder="e.g. Tarpaulin 440gsm, ACP 3mm" onChange={(e) => set(i, { material: e.target.value })} />
            </Field>
          </div>
          <div className="col-span-2 sm:col-span-6">
            <Field label="Specifications">
              <Textarea rows={2} value={it.specs} placeholder="Size, material, finishing, eyelets…" onChange={(e) => set(i, { specs: e.target.value })} />
            </Field>
          </div>
        </div>
      ))}
      <Button type="button" variant="outline" onClick={() => onChange([...items, emptyItem()])}>
        + Add item
      </Button>
    </div>
  )
}

export default function NewOrder() {
  const nav = useNavigate()
  const [custQ, setCustQ] = useState('')
  const [customers, setCustomers] = useState<Customer[]>([])
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [newCust, setNewCust] = useState<{ name: string; phone: string; company: string } | null>(null)
  const [title, setTitle] = useState('')
  const [needsDesign, setNeedsDesign] = useState(true)
  const [needsInstall, setNeedsInstall] = useState(false)
  const [deadline, setDeadline] = useState('')
  const [complexity, setComplexity] = useState('')
  const { data: lk } = useAsync(() => api.listLookups(), [], false)
  const [priority, setPriority] = useState<Priority>('normal')
  const [notes, setNotes] = useState('')
  const [items, setItems] = useState<ItemDraft[]>([emptyItem()])
  const { busy, error, run, setError } = useAction()

  useEffect(() => {
    if (customer || newCust) return
    const t = setTimeout(() => {
      api.listCustomers(custQ).then(setCustomers).catch(setError)
    }, 200)
    return () => clearTimeout(t)
  }, [custQ, customer, newCust, setError])

  const submit = () =>
    run(async () => {
      if (items.some((i) => !i.product.trim() || !(i.quantity > 0))) throw new Error('Each item needs a product and a quantity above 0')
      const id = await api.createOrder({
        customer_id: customer?.id ?? null,
        new_customer: newCust ?? undefined,
        title,
        needs_design: needsDesign,
        needs_installation: needsInstall,
        deadline: fromLocalInput(deadline),
        priority,
        complexity: complexity || null,
        notes,
        items: items.map(({ id: _id, ...i }) => { void _id; return i }),
      })
      nav(`/orders/${id}`, { replace: true })
    })

  return (
    <div className="space-y-4">
      <PageHeader title="New Order" subtitle="Selling price is entered on the order page after saving." />
      <Card><CardHeader><CardTitle>Customer</CardTitle></CardHeader><CardContent>
        {customer ? (
          <div className="flex items-center justify-between rounded-xl bg-brand/20 p-3">
            <div>
              <div className="font-semibold">{customer.name}</div>
              <div className="text-xs text-foreground/60">{[customer.phone, customer.company].filter(Boolean).join(' · ')}</div>
            </div>
            <Button variant="ghost" onClick={() => setCustomer(null)}>Change</Button>
          </div>
        ) : newCust ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Name *"><Input value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} /></Field>
            <Field label="Phone"><Input type="tel" value={newCust.phone} onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })} /></Field>
            <Field label="Company"><Input value={newCust.company} onChange={(e) => setNewCust({ ...newCust, company: e.target.value })} /></Field>
            <div><Button variant="ghost" onClick={() => setNewCust(null)}>Pick existing instead</Button></div>
          </div>
        ) : (
          <div className="space-y-2">
            <Input type="search" placeholder="Search customer by name or phone" value={custQ} onChange={(e) => setCustQ(e.target.value)} />
            <div className="max-h-56 divide-y divide-foreground/5 overflow-y-auto">
              {customers.slice(0, 20).map((c) => (
                <button key={c.id} className="block w-full px-2 py-2 text-left hover:bg-foreground/5" onClick={() => setCustomer(c)}>
                  <div className="text-sm font-semibold">{c.name}</div>
                  <div className="text-xs text-foreground/60">{[c.phone, c.company].filter(Boolean).join(' · ')}</div>
                </button>
              ))}
            </div>
            <Button variant="outline" onClick={() => setNewCust({ name: custQ, phone: '', company: '' })}>+ New customer</Button>
          </div>
        )}
      </CardContent></Card>

      <Card><CardHeader><CardTitle>Job</CardTitle></CardHeader><CardContent>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Order title *"><Input value={title} placeholder="e.g. Shop front signboard" onChange={(e) => setTitle(e.target.value)} /></Field>
          </div>
          <ScheduleDateTime label="Deadline (Malaysia time)" value={deadline} onChange={setDeadline} kinds={['printing', 'operating']} defaultTime="last" />
          <Field label="Priority">
            <NativeSelect value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              <option value="normal">Normal</option>
              <option value="urgent">Urgent</option>
            </NativeSelect>
          </Field>
          <Field label="Job complexity">
            <NativeSelect value={complexity} onChange={(e) => setComplexity(e.target.value)}>
              <option value="">Not set</option>
              {(lk ? activeOf(lk, 'complexity') : []).map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </NativeSelect>
          </Field>
          <Label className="min-h-11 gap-3 font-normal"><Switch checked={needsDesign} onCheckedChange={setNeedsDesign} />Needs design</Label>
          <Label className="min-h-11 gap-3 font-normal"><Switch checked={needsInstall} onCheckedChange={setNeedsInstall} />Needs installation</Label>
          <div className="sm:col-span-2">
            <Field label="Notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </div>
        </div>
      </CardContent></Card>

      <Card><CardHeader><CardTitle>Items</CardTitle></CardHeader><CardContent>
        <ItemsEditor items={items} onChange={setItems} />
      </CardContent></Card>

      <ErrorBox error={error} />
      <div className="flex gap-2">
        <Button busy={busy} disabled={!title.trim() || (!customer && !newCust?.name.trim())} onClick={() => void submit()}>
          Create order
        </Button>
        <Button variant="ghost" onClick={() => nav(-1)}>Cancel</Button>
      </div>
    </div>
  )
}
