import { MovementList, MovementModal } from '../inventory/Inventory'
import { CheckIcon, ExternalLinkIcon } from 'lucide-react'
import { getLocationOnce } from '../../lib/geo'
import { JobCostCard } from '../finance/Finance'
import { ScheduleDateTime } from '../../components/ScheduleDateTime'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMe } from '../../auth/AuthContext'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox, Loading, PageHeader, StatusBadge } from '@/components/app'
import { api } from '../../data/api'
import { durationText, formatDateTime, formatRM, fromLocalInput, toLocalInput } from '../../lib/format'
import { can, type PermissionMap } from '../../lib/permissions'
import { labelOf, activeOf } from '../../lib/lookups'
import { DelayModal, DelaysCard, DeadlineHistory, IssuesCard } from './OrderRecords'
import { type FileKind, type LookupList, type LookupOption, type JobType, type OrderDetail as Detail, type PaymentStatus, type Priority, type StaffName } from '../../lib/types'
import { useAction, useAsync } from '../../lib/useAsync'
import { allowedTransitions, isOpen, isOverdue, STATUS_LABELS, type Transition } from '../../lib/workflow'
import { ItemsEditor, type ItemDraft } from './NewOrder'

export default function OrderDetail() {
  const { id = '' } = useParams()
  const me = useMe()
  const { data: o, error, loading, reload } = useAsync(() => api.getOrder(id), [id])
  const { data: staff } = useAsync(() => api.listStaffNames(), [], false)
  const { data: lookupData } = useAsync(() => api.listLookups(), [], false)
  const lookups = lookupData ?? []

  if (loading && !o) return <Loading />
  if (!o) return <ErrorBox error={error ?? 'Order not found'} />

  const perms = me.permissions
  const canEdit = can(perms, 'orders', 'manage') || (can(perms, 'orders', 'use') && o.created_by === me.profile.id && o.status === 'new')
  const overdue = isOverdue(o)

  return (
    <div className="space-y-4">
      <div className="text-sm">
        <Link to="/orders" className="text-foreground/60 underline">Orders</Link> / <span className="font-mono">{o.order_no}</span>
      </div>
      <PageHeader
        title={o.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{o.order_no}</span> · {o.customer_name}
            {o.priority === 'urgent' && <Badge variant="yellow">Urgent</Badge>}
            {overdue && <Badge variant="red">Overdue</Badge>}
          </span>
        }
        action={<StatusBadge status={o.status} />}
      />
      <ErrorBox error={error} />
      <StatusActions o={o} perms={perms} userId={me.profile.id} lookups={lookups} staff={staff ?? []} onDone={reload} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <DetailsCard o={o} canEdit={canEdit} lookups={lookups} staff={staff ?? []} onDone={reload} />
          <ItemsCard o={o} canEdit={canEdit} onDone={reload} />
          <ProductionStepsCard o={o} perms={perms} userId={me.profile.id} onDone={reload} />
          <DelaysCard o={o} perms={perms} lookups={lookups} staff={staff ?? []} userId={me.profile.id} onDone={reload} />
          <IssuesCard o={o} perms={perms} lookups={lookups} staff={staff ?? []} onDone={reload} />
          {o.pricing !== null || can(perms, 'pricing', 'view') ? <PricingCard o={o} perms={perms} onDone={reload} /> : null}
          {o.needs_installation && <InstallationCard o={o} canEdit={can(perms, 'orders', 'manage') || can(perms, 'installation', 'manage')} onDone={reload} />}
          <FilesCard o={o} perms={perms} onDone={reload} />
          <MaterialsUsedCard o={o} perms={perms} />
          {can(perms, 'finance', 'full') && <JobCostCard o={o} />}
        </div>
        <div className="space-y-4">
          <AssigneesCard o={o} perms={perms} staff={staff ?? []} onDone={reload} />
          <TimelineCard o={o} lookups={lookups} onDone={reload} />
        </div>
      </div>
    </div>
  )
}

function StatusActions({ o, perms, userId, lookups, staff, onDone }: { o: Detail; perms: PermissionMap; userId: string; lookups: LookupOption[]; staff: StaffName[]; onDone: () => void }) {
  const ts = allowedTransitions(o, perms, userId, o.assignees)
  const [pending, setPending] = useState<Transition | null>(null)
  const [note, setNote] = useState('')
  const [reason, setReason] = useState('')
  const [who, setWho] = useState('')
  const [delayOpen, setDelayOpen] = useState(false)
  const { busy, error, run } = useAction()

  const go = (t: Transition, n: string) =>
    run(async () => {
      await api.changeStatus(o.id, t.to, n, { reason: reasonList(t) ? reason : null, responsible_user_id: who || null })
      setPending(null)
      setNote('')
      setReason('')
      setWho('')
      onDone()
    })

  // Sending design back and cancelling need a reason from the Owner's list (migration 0011).
  const reasonList = (t: Transition | null) => (t && o.status === 'awaiting_approval' && t.to === 'design' ? 'revision_reason' : t?.to === 'cancelled' ? 'cancel_reason' : null)
  const list = reasonList(pending)
  const main = ts.filter((t) => !['on_hold', 'cancelled'].includes(t.to))
  const canStartDesign = o.status === 'design' && can(perms, 'design', 'manage') && !designStartedNow(o)
  const side = ts.filter((t) => ['on_hold', 'cancelled'].includes(t.to))

  if (!isOpen(o.status) && ts.length === 0) return null
  return (
    <Card><CardContent>
      <div className="flex flex-wrap items-center gap-2">
        {canStartDesign && (
          <Button variant="dark" busy={busy && !pending} onClick={() => void run(async () => { await api.startDesign(o.id); onDone() })}>
            Start design
          </Button>
        )}
        {main.length === 0 && !canStartDesign && <span className="text-sm text-foreground/60">No status change available for you at this stage.</span>}
        {main.map((t) => (
          <Button key={t.to} onClick={() => (t.noteRequired ? setPending(t) : void go(t, ''))} busy={busy && !pending}>
            {t.label}
          </Button>
        ))}
        {isOpen(o.status) && (
          <Button variant="outline" onClick={() => setDelayOpen(true)}>
            Report delay
          </Button>
        )}
        {side.map((t) => (
          <Button key={t.to} variant={t.to === 'cancelled' ? 'ghost' : 'outline'} className={t.to === 'cancelled' ? 'text-red-600' : ''} onClick={() => setPending(t)}>
            {t.label}
          </Button>
        ))}
      </div>
      {!pending && <div className="mt-2"><ErrorBox error={error} /></div>}
      <Dialog open={!!pending} onOpenChange={(o) => { if (!o) setPending(null) }}><DialogContent><DialogHeader><DialogTitle>{pending?.label ?? ''}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <p className="text-sm">
            {STATUS_LABELS[o.status]} → <b>{pending && STATUS_LABELS[pending.to]}</b>
          </p>
          {list && (
            <Field label="Reason (required)">
              <NativeSelect value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Choose a reason…</option>
                {activeOf(lookups, list).map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
              </NativeSelect>
            </Field>
          )}
          {list === 'revision_reason' && lookups.find((l) => l.list === list && l.key === reason)?.attrs.counts_against_staff === true && (
            <Field label="Whose mistake?" hint="Automatic if there is one designer on the job">
              <NativeSelect value={who} onChange={(e) => setWho(e.target.value)}>
                <option value="">Automatic</option>
                {staff.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
              </NativeSelect>
            </Field>
          )}
          <Field label="Note (required)" hint={pending?.noteHint}>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
          </Field>
          <ErrorBox error={error} />
          <Button busy={busy} disabled={!note.trim() || (!!list && !reason)} onClick={() => pending && void go(pending, note)}>
            Confirm
          </Button>
        </div>
      </DialogContent></Dialog>
      <DelayModal open={delayOpen} onClose={() => setDelayOpen(false)} o={o} lookups={lookups} staff={staff} onDone={onDone} />
    </CardContent></Card>
  )
}

/** D1: design is started if "Start design" was recorded after the order last entered Design. */
function designStartedNow(o: Detail): boolean {
  let entered = ''
  for (const e of o.events) if (e.kind === 'status' && e.to_status === 'design') entered = e.created_at
  return o.events.some((e) => e.kind === 'design_started' && e.created_at >= entered)
}

function DetailsCard({ o, canEdit, lookups, staff, onDone }: { o: Detail; canEdit: boolean; lookups: LookupOption[]; staff: StaffName[]; onDone: () => void }) {
  const [edit, setEdit] = useState(false)
  const [dReason, setDReason] = useState('')
  const [dNote, setDNote] = useState('')
  const [f, setF] = useState({ title: o.title, deadline: toLocalInput(o.deadline), complexity: o.complexity ?? '', priority: o.priority, needs_design: o.needs_design, needs_installation: o.needs_installation, notes: o.notes })
  const { busy, error, run } = useAction()
  const approvalWait = useMemo(() => customerWaitMs(o), [o])

  if (edit)
    return (
      <Card><CardHeader><CardTitle>Edit details</CardTitle></CardHeader><CardContent>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field></div>
          <ScheduleDateTime label="Deadline (Malaysia time)" value={f.deadline} onChange={(v) => setF({ ...f, deadline: v })} kinds={['printing', 'operating']} excludeOrderId={o.id} defaultTime="last" />
          {f.deadline !== toLocalInput(o.deadline) && (
            <>
              <Field label="Why is the deadline changing?">
                <NativeSelect value={dReason} onChange={(e) => setDReason(e.target.value)}>
                  <option value="">Choose a reason</option>
                  {activeOf(lookups, 'deadline_reason').map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Details (optional)"><Input value={dNote} onChange={(e) => setDNote(e.target.value)} /></Field>
            </>
          )}
          <Field label="Job complexity">
            <NativeSelect value={f.complexity} onChange={(e) => setF({ ...f, complexity: e.target.value })}>
              <option value="">Not set</option>
              {activeOf(lookups, 'complexity').map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Priority">
            <NativeSelect value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as Priority })}>
              <option value="normal">Normal</option>
              <option value="urgent">Urgent</option>
            </NativeSelect>
          </Field>
          <Label className="min-h-11 gap-3 font-normal"><Switch checked={f.needs_design} onCheckedChange={(v) => setF({ ...f, needs_design: v })} disabled={o.status !== 'new'} />Needs design</Label>
          <Label className="min-h-11 gap-3 font-normal"><Switch checked={f.needs_installation} onCheckedChange={(v) => setF({ ...f, needs_installation: v })} disabled={['installation', 'ready_for_collection', 'completed', 'cancelled'].includes(o.status)} />Needs installation</Label>
          <div className="sm:col-span-2"><Field label="Notes"><Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
        </div>
        <div className="mt-3"><ErrorBox error={error} /></div>
        <div className="mt-3 flex gap-2">
          <Button busy={busy} onClick={() => void run(async () => { const { deadline, complexity, ...rest } = f
            await api.updateOrder(o.id, { ...rest, complexity: complexity || null })
            if (deadline !== toLocalInput(o.deadline)) await api.setDeadline(o.id, fromLocalInput(deadline), dReason, dNote)
            setEdit(false); onDone() })}>Save</Button>
          <Button variant="ghost" onClick={() => setEdit(false)}>Cancel</Button>
        </div>
      </CardContent></Card>
    )

  return (
    <Card><CardHeader><CardTitle>Details</CardTitle><CardAction>{canEdit && <Button variant="ghost" onClick={() => setEdit(true)}>Edit</Button>}</CardAction></CardHeader><CardContent>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <Info k="Customer" v={o.customer ? <>{o.customer.name}<div className="text-xs text-foreground/60">{[o.customer.phone, o.customer.company].filter(Boolean).join(' · ')}</div></> : o.customer_name} />
        <Info k="Deadline" v={<span className={isOverdue(o) ? 'font-semibold text-red-600' : ''}>{formatDateTime(o.deadline)}</span>} />
        {o.original_deadline && o.original_deadline !== o.deadline && <Info k="Original deadline" v={formatDateTime(o.original_deadline)} />}
        <Info k="Complexity" v={o.complexity ? labelOf(lookups, 'complexity', o.complexity) : 'Not set'} />
        <Info k="Created" v={formatDateTime(o.created_at)} />
        <Info k="Design" v={o.needs_design ? 'Needed' : 'Not needed'} />
        <Info k="Installation" v={o.needs_installation ? 'Needed' : 'Collection / delivery'} />
        {approvalWait > 0 && <Info k="Waiting for customer" v={durationText(approvalWait)} />}
      </dl>
      {o.notes && <p className="mt-3 whitespace-pre-wrap rounded-xl bg-foreground/[0.03] p-3 text-sm">{o.notes}</p>}
      <DeadlineHistory o={o} lookups={lookups} staff={staff} />
    </CardContent></Card>
  )
}

/** Total time spent in "Awaiting Customer Approval" (customer delay, not staff delay). */
function customerWaitMs(o: Detail): number {
  let total = 0
  let since: number | null = null
  for (const e of o.events) {
    if (e.kind !== 'status' && e.kind !== 'created') continue
    if (e.to_status === 'awaiting_approval') since = new Date(e.created_at).getTime()
    else if (since !== null && e.from_status === 'awaiting_approval') {
      total += new Date(e.created_at).getTime() - since
      since = null
    }
  }
  if (since !== null) total += Date.now() - since
  return total
}

const Info = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div>
    <dt className="text-xs font-semibold text-foreground/50">{k}</dt>
    <dd>{v}</dd>
  </div>
)

function ItemsCard({ o, canEdit, onDone }: { o: Detail; canEdit: boolean; onDone: () => void }) {
  const [edit, setEdit] = useState(false)
  const [items, setItems] = useState<ItemDraft[]>(o.items)
  const { busy, error, run } = useAction()
  return (
    <Card><CardHeader><CardTitle>Items & specifications</CardTitle><CardAction>{canEdit && !edit && <Button variant="ghost" onClick={() => { setItems(o.items); setEdit(true) }}>Edit</Button>}</CardAction></CardHeader><CardContent>
      {edit ? (
        <>
          <ItemsEditor items={items} onChange={setItems} />
          <div className="mt-3"><ErrorBox error={error} /></div>
          <div className="mt-3 flex gap-2">
            <Button busy={busy} onClick={() => void run(async () => { await api.saveItems(o.id, items); setEdit(false); onDone() })}>Save items</Button>
            <Button variant="ghost" onClick={() => setEdit(false)}>Cancel</Button>
          </div>
        </>
      ) : o.items.length === 0 ? (
        <Empty><EmptyDescription>No items.</EmptyDescription></Empty>
      ) : (
        <div className="divide-y divide-foreground/5">
          {o.items.map((it) => (
            <div key={it.id} className="py-2">
              <div className="flex justify-between gap-2">
                <div className="font-semibold">
                  <span className="mr-2 rounded bg-foreground/5 px-1.5 py-0.5 text-xs font-medium">{it.product_category}</span>
                  {it.product}
                </div>
                <div className="whitespace-nowrap font-semibold">
                  {it.quantity} {it.unit}
                </div>
              </div>
              {(it.width || it.material) && (
                <div className="mt-1 flex flex-wrap gap-1 text-xs">
                  {it.width && it.height ? <Badge variant="zinc">{it.width} × {it.height} {it.size_unit ?? ''}</Badge> : null}
                  {it.material ? <Badge variant="zinc">{it.material}</Badge> : null}
                </div>
              )}
              {it.specs && <div className="mt-1 whitespace-pre-wrap text-sm text-foreground/70">{it.specs}</div>}
            </div>
          ))}
        </div>
      )}
    </CardContent></Card>
  )
}

function PricingCard({ o, perms, onDone }: { o: Detail; perms: PermissionMap; onDone: () => void }) {
  const canPrice = can(perms, 'pricing', 'manage')
  const canDiscount = can(perms, 'discount', 'use')
  const p = o.pricing
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(o.items.map((i) => [i.id, String(p?.lines.find((l) => l.item_id === i.id)?.unit_price ?? '')])))
  const [discount, setDiscount] = useState(String(p?.discount ?? 0))
  const [pay, setPay] = useState<PaymentStatus>(p?.payment_status ?? 'unpaid')
  const [paid, setPaid] = useState(String(p?.amount_paid ?? 0))
  const [editing, setEditing] = useState(!p && canPrice)
  const { busy, error, run } = useAction()
  const subtotal = o.items.reduce((s, i) => s + (Number(prices[i.id]) || 0) * i.quantity, 0)

  return (
    <Card><CardHeader><CardTitle>Selling price & payment</CardTitle><CardAction>{canPrice && !editing && <Button variant="ghost" onClick={() => setEditing(true)}>Edit</Button>}</CardAction></CardHeader><CardContent>
      <p className="mb-3 text-xs text-foreground/50">Typed by hand until the calculator is added. A snapshot is saved so later rate changes never alter this order.</p>
      {editing ? (
        <div className="space-y-3">
          {o.items.map((i) => (
            <div key={i.id} className="flex items-end gap-2">
              <div className="flex-1 text-sm">
                {i.product} <span className="text-foreground/50">× {i.quantity} {i.unit}</span>
              </div>
              <div className="w-36">
                <Field label="Unit price (RM)">
                  <Input type="number" min={0} step="0.01" inputMode="decimal" value={prices[i.id] ?? ''} onChange={(e) => setPrices({ ...prices, [i.id]: e.target.value })} />
                </Field>
              </div>
            </div>
          ))}
          <div className="flex items-end gap-2">
            <div className="flex-1 text-sm">Discount {!canDiscount && <span className="text-xs text-foreground/50">(Owner only)</span>}</div>
            <div className="w-36">
              <Input type="number" min={0} step="0.01" value={discount} disabled={!canDiscount} onChange={(e) => setDiscount(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-between border-t pt-2 font-semibold">
            <span>Total</span>
            <span>{formatRM(subtotal - (Number(discount) || 0))}</span>
          </div>
          <ErrorBox error={error} />
          <div className="flex gap-2">
            <Button busy={busy} onClick={() =>
                void run(async () => {
                  await api.savePricing(o.id, o.items.map((i) => ({ item_id: i.id, unit_price: Number(prices[i.id]) || 0, amount: 0 })), Number(discount) || 0)
                  setEditing(false)
                  onDone()
                })
              }>
              Save price
            </Button>
            {p && <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
          </div>
        </div>
      ) : p ? (
        <div className="space-y-1 text-sm">
          {p.lines.map((l) => {
            const it = o.items.find((i) => i.id === l.item_id)
            return (
              <div key={l.item_id} className="flex justify-between">
                <span>{it?.product ?? 'Item'} × {it?.quantity} @ {formatRM(l.unit_price)}</span>
                <span>{formatRM(l.amount)}</span>
              </div>
            )
          })}
          {p.discount > 0 && <div className="flex justify-between text-foreground/60"><span>Discount</span><span>− {formatRM(p.discount)}</span></div>}
          <div className="flex justify-between border-t pt-2 text-base font-semibold"><span>Total</span><span>{formatRM(p.total)}</span></div>
          <div className="text-xs text-foreground/50">Priced {formatDateTime(p.priced_at)}</div>
        </div>
      ) : (
        <Empty><EmptyDescription>No selling price yet.</EmptyDescription></Empty>
      )}

      {p && (
        <div className="mt-4 border-t pt-3">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Payment">
              <NativeSelect value={pay} disabled={!canPrice} onChange={(e) => setPay(e.target.value as PaymentStatus)}>
                <option value="unpaid">Unpaid</option>
                <option value="deposit">Deposit paid</option>
                <option value="paid">Fully paid</option>
              </NativeSelect>
            </Field>
            <Field label="Amount paid (RM)">
              <Input type="number" min={0} step="0.01" value={paid} disabled={!canPrice} onChange={(e) => setPaid(e.target.value)} />
            </Field>
          </div>
          <div className="mt-1 text-xs text-foreground/60">Balance: {formatRM(p.total - p.amount_paid)}</div>
          {canPrice && (pay !== p.payment_status || Number(paid) !== p.amount_paid) && (
            <Button className="mt-2" busy={busy} onClick={() => void run(async () => { await api.savePayment(o.id, pay, Number(paid) || 0); onDone() })}>
              Save payment
            </Button>
          )}
        </div>
      )}
    </CardContent></Card>
  )
}

function InstallationCard({ o, canEdit, onDone }: { o: Detail; canEdit: boolean; onDone: () => void }) {
  const i = o.installation
  const [edit, setEdit] = useState(false)
  const [f, setF] = useState({ site_name: i?.site_name ?? '', site_address: i?.site_address ?? '', contact_name: i?.contact_name ?? '', contact_phone: i?.contact_phone ?? '', scheduled_at: toLocalInput(i?.scheduled_at), notes: i?.notes ?? '', site_lat: i?.site_lat ?? null, site_lng: i?.site_lng ?? null, site_radius_m: i?.site_radius_m ?? 50 })
  const loc = useAction()
  const { busy, error, run } = useAction()
  return (
    <Card><CardHeader><CardTitle>Installation</CardTitle><CardAction>{canEdit && !edit && <Button variant="ghost" onClick={() => setEdit(true)}>Edit</Button>}</CardAction></CardHeader><CardContent>
      {edit ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Site name" hint="Short name shown on the Workshop TV, e.g. shop or building name"><Input value={f.site_name} onChange={(e) => setF({ ...f, site_name: e.target.value })} /></Field></div>
          <div className="sm:col-span-2"><Field label="Site address"><Textarea rows={2} value={f.site_address} onChange={(e) => setF({ ...f, site_address: e.target.value })} /></Field></div>
          <Field label="Site contact"><Input value={f.contact_name} onChange={(e) => setF({ ...f, contact_name: e.target.value })} /></Field>
          <Field label="Contact phone"><Input type="tel" value={f.contact_phone} onChange={(e) => setF({ ...f, contact_phone: e.target.value })} /></Field>
          <div className="sm:col-span-2"><ScheduleDateTime label="Installation date (Malaysia time)" value={f.scheduled_at} onChange={(v) => setF({ ...f, scheduled_at: v })} kinds={['installation']} excludeOrderId={o.id} /></div>
          <div className="sm:col-span-2"><Field label="Notes"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
          <div className="sm:col-span-2 rounded-xl bg-foreground/5 p-3">
            <div className="mb-2 text-xs font-semibold text-foreground/60">Site location for staff check-in (optional)</div>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Latitude"><Input type="number" step="0.000001" value={f.site_lat ?? ''} onChange={(e) => setF({ ...f, site_lat: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
              <Field label="Longitude"><Input type="number" step="0.000001" value={f.site_lng ?? ''} onChange={(e) => setF({ ...f, site_lng: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
              <Field label="Radius (m)"><Input type="number" min={10} max={1000} value={f.site_radius_m} onChange={(e) => setF({ ...f, site_radius_m: Number(e.target.value) })} /></Field>
            </div>
            <Button variant="ghost" className="mt-1" busy={loc.busy} onClick={() => void loc.run(async () => { const g = await getLocationOnce(); setF({ ...f, site_lat: Math.round(g.lat * 1e6) / 1e6, site_lng: Math.round(g.lng * 1e6) / 1e6 }) })}>Use my current location (when at the site)</Button>
            <ErrorBox error={loc.error} />
          </div>
          <div className="sm:col-span-2"><ErrorBox error={error} /></div>
          <div className="flex gap-2">
            <Button busy={busy} onClick={() => void run(async () => { await api.saveInstallation({ order_id: o.id, ...f, scheduled_at: fromLocalInput(f.scheduled_at) }); setEdit(false); onDone() })}>Save</Button>
            <Button variant="ghost" onClick={() => setEdit(false)}>Cancel</Button>
          </div>
        </div>
      ) : i ? (
        <dl className="grid grid-cols-2 gap-3 text-sm">
 {i.site_name && <div className="col-span-2"><Info k="Site name" v={i.site_name} /></div>}
          <div className="col-span-2"><Info k="Site address" v={<span className="whitespace-pre-wrap">{i.site_address || '–'}</span>} /></div>
          <Info k="Contact" v={i.contact_name || '–'} />
          <Info k="Phone" v={i.contact_phone ? <a className="underline" href={`tel:${i.contact_phone}`}>{i.contact_phone}</a> : '–'} />
          <Info k="Scheduled" v={formatDateTime(i.scheduled_at)} />
          {i.notes && <Info k="Notes" v={i.notes} />}
          <Info k="Site check-in" v={i.site_lat != null && i.site_lng != null ? <a className="underline" href={`https://www.google.com/maps?q=${i.site_lat},${i.site_lng}`} target="_blank" rel="noreferrer">Set · {i.site_radius_m ?? 50} m <ExternalLinkIcon className="inline size-3.5 align-baseline" /></a> : 'Location not set'} />
        </dl>
      ) : (
        <Empty><EmptyDescription>No installation details yet.</EmptyDescription></Empty>
      )}
    </CardContent></Card>
  )
}

function FilesCard({ o, perms, onDone }: { o: Detail; perms: PermissionMap; onDone: () => void }) {
  const canDesign = can(perms, 'design', 'manage')
  const kinds: FileKind[] = canDesign ? ['artwork', 'approval', 'photo'] : ['photo']
  const [kind, setKind] = useState<FileKind>(kinds[0])
  const { busy, error, run } = useAction()
  const [urls, setUrls] = useState<Record<string, string>>({})
  const open = (path: string) => void run(async () => {
    const u = await api.fileUrl(path)
    setUrls((x) => ({ ...x, [path]: u }))
  })
  const labels: Record<FileKind, string> = { artwork: 'Artwork', approval: 'Approval proof', photo: 'Job photo' }
  return (
    <Card><CardHeader><CardTitle>Files</CardTitle></CardHeader><CardContent>
      {o.files.length === 0 ? (
        <Empty><EmptyDescription>No files{!canDesign ? ' you can view' : ''} yet.</EmptyDescription></Empty>
      ) : (
        <ul className="divide-y divide-foreground/5 text-sm">
          {o.files.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                {urls[f.storage_path] ? (
                  <a className="truncate font-medium text-blue-700 underline" href={urls[f.storage_path]} target="_blank" rel="noreferrer">Open {f.name} <ExternalLinkIcon className="inline size-3.5 align-baseline" /></a>
                ) : (
                  <Button variant="link" size="inline" className="truncate" onClick={() => open(f.storage_path)}>{f.name}</Button>
                )}
                {urls[f.storage_path]?.startsWith('data:image') && <img src={urls[f.storage_path]} alt={f.name} className="mt-2 max-h-48 rounded-lg" />}
                <div className="text-xs text-foreground/50">{labels[f.kind]} · {formatDateTime(f.created_at)}</div>
              </div>
              {f.kind === 'artwork' && (f.approved_at ? <Badge variant="green">Approved</Badge> : <Badge variant="zinc">Draft</Badge>)}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
        <NativeSelect className="w-auto" value={kind} onChange={(e) => setKind(e.target.value as FileKind)}>
          {kinds.map((k) => <option key={k} value={k}>{labels[k]}</option>)}
        </NativeSelect>
        <label className={`inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-foreground/15 bg-card px-4 text-sm font-semibold hover:bg-foreground/5 ${busy ? 'opacity-50' : ''}`}>
          {busy ? 'Uploading…' : 'Upload file'}
          <input
            type="file"
            className="hidden"
            accept="image/*,application/pdf"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void run(async () => { await api.uploadFile(o.id, kind, file); onDone() })
            }}
          />
        </label>
      </div>
      {!canDesign && <p className="mt-2 text-xs text-foreground/50">You see approved artwork and job photos only.</p>}
      <div className="mt-2"><ErrorBox error={error} /></div>
    </CardContent></Card>
  )
}

function AssigneesCard({ o, perms, staff, onDone }: { o: Detail; perms: PermissionMap; staff: StaffName[]; onDone: () => void }) {
  const jobs: JobType[] = ['design', 'production', 'installation']
  const shown = jobs.filter((j) => (j === 'design' ? o.needs_design : j === 'installation' ? o.needs_installation : true))
  const canAssign = (j: JobType) => can(perms, 'orders', 'manage') || can(perms, j, 'manage')
  const [editing, setEditing] = useState<JobType | null>(null)
  const [sel, setSel] = useState<string[]>([])
  const { busy, error, run } = useAction()
  const name = (id: string) => staff.find((s) => s.id === id)?.full_name ?? 'Unknown'
  const label: Record<JobType, string> = { design: 'Design', production: 'Production', installation: 'Installation' }

  return (
    <Card><CardHeader><CardTitle>Assigned staff</CardTitle></CardHeader><CardContent>
      <div className="space-y-3">
        {shown.map((j) => {
          const ids = o.assignees.filter((a) => a.job_type === j).map((a) => a.user_id)
          return (
            <div key={j}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground/50">{label[j]}</span>
                {canAssign(j) && isOpen(o.status) && editing !== j && (
                  <Button variant="link" size="inline" className="text-xs" onClick={() => { setSel(ids); setEditing(j) }}>Change</Button>
                )}
              </div>
              {editing === j ? (
                <div className="mt-1 space-y-1">
                  {staff.filter((s) => s.active).map((s) => (
                    <Label key={s.id} className="min-h-11 gap-3 font-normal"><Switch checked={sel.includes(s.id)} onCheckedChange={(v) => setSel(v ? [...sel, s.id] : sel.filter((x) => x !== s.id))} />{s.full_name}</Label>
                  ))}
                  <ErrorBox error={error} />
                  <div className="flex gap-2">
                    <Button busy={busy} onClick={() => void run(async () => { await api.setAssignees(o.id, j, sel); setEditing(null); onDone() })}>Save</Button>
                    <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                  </div>
                </div>
              ) : (
                <div className="mt-1 flex flex-wrap gap-1">
                  {ids.length === 0 ? <span className="text-sm text-foreground/40">Not assigned</span> : ids.map((id) => <Badge key={id} variant="zinc">{name(id)}</Badge>)}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </CardContent></Card>
  )
}

function TimelineCard({ o, lookups, onDone }: { o: Detail; lookups: LookupOption[]; onDone: () => void }) {
  const [note, setNote] = useState('')
  const { busy, error, run } = useAction()
  return (
    <Card><CardHeader><CardTitle>Activity timeline</CardTitle></CardHeader><CardContent>
      <ol className="relative space-y-3 border-l-2 border-foreground/10 pl-4">
        {[...o.events].reverse().map((e) => (
          <li key={e.id} className="relative">
            <span className={`absolute -left-[23px] top-1 h-3 w-3 rounded-full ${e.kind === 'delay' || e.kind === 'issue' ? 'bg-red-500' : e.kind === 'status' || e.kind === 'created' ? 'bg-brand' : 'bg-foreground/30'}`} />
            <div className="text-sm">
              {e.kind === 'status' && e.from_status && e.to_status ? (
                <span><b>{STATUS_LABELS[e.from_status]}</b> → <b>{STATUS_LABELS[e.to_status]}</b>{e.reason_code && e.reason_list ? <span className="text-foreground/60"> · {labelOf(lookups, e.reason_list as LookupList, e.reason_code)}</span> : null}</span>
              ) : e.kind === 'delay' ? (
                <span className="font-semibold text-red-700">Delay: {e.delay_reason ? labelOf(lookups, 'delay_cause', e.delay_reason) : ''}</span>
              ) : e.kind === 'created' ? (
                <b>Order created</b>
              ) : null}
              {e.note && !(e.kind === 'created' && e.note === 'Order created') && <div className="whitespace-pre-wrap text-foreground/80">{e.note}</div>}
            </div>
            <div className="text-xs text-foreground/50">{e.actor_name} · {formatDateTime(e.created_at)}</div>
          </li>
        ))}
      </ol>
      <div className="mt-4 space-y-2 border-t pt-3">
        <Textarea rows={2} placeholder="Add a note" value={note} onChange={(e) => setNote(e.target.value)} />
        <ErrorBox error={error} />
        <Button variant="outline" busy={busy} disabled={!note.trim()} onClick={() => void run(async () => { await api.addNote(o.id, note); setNote(''); onDone() })}>
          Add note
        </Button>
      </div>
    </CardContent></Card>
  )
}

function ProductionStepsCard({ o, perms, userId, onDone }: { o: Detail; perms: PermissionMap; userId: string; onDone: () => void }) {
  const canChoose = (can(perms, 'orders', 'manage') || can(perms, 'production', 'manage')) && isOpen(o.status)
  const assigned = o.assignees.some((a) => a.user_id === userId && a.job_type === 'production')
  const canTick = o.status === 'production' && (can(perms, 'production', 'manage') || (can(perms, 'production', 'use') && assigned))
  const { data: all } = useAsync(() => api.listProductionSteps(), [], false)
  const [editing, setEditing] = useState(false)
  const [sel, setSel] = useState<string[]>([])
  const { busy, error, run } = useAction()
  if (!canChoose && o.steps.length === 0) return null
  const done = o.steps.filter((s) => s.done_at).length

  return (
    <Card><CardHeader><CardTitle>{<>Production steps {o.steps.length > 0 && <span className="text-sm font-normal text-foreground/50">· {done} of {o.steps.length} done</span>}</>}</CardTitle><CardAction>{canChoose && !editing && <Button variant="ghost" onClick={() => { setSel(o.steps.map((s) => s.step)); setEditing(true) }}>{o.steps.length ? 'Change' : 'Choose steps'}</Button>}</CardAction></CardHeader><CardContent>
      {editing ? (
        <div className="space-y-1">
          <p className="text-xs text-foreground/50">Tick only the steps this job needs. They show on the Workshop TV.</p>
          {(all ?? []).filter((p) => p.active || sel.includes(p.key)).map((p) => (
            <Label key={p.key} className="min-h-11 gap-3 font-normal"><Switch checked={sel.includes(p.key)} onCheckedChange={(v) => setSel(v ? [...sel, p.key] : sel.filter((x) => x !== p.key))} />{p.label}</Label>
          ))}
          <ErrorBox error={error} />
          <div className="flex gap-2 pt-1">
            <Button busy={busy} onClick={() => void run(async () => { await api.setOrderSteps(o.id, sel); setEditing(false); onDone() })}>Save steps</Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </div>
      ) : o.steps.length === 0 ? (
        <Empty><EmptyDescription>No production steps chosen yet.</EmptyDescription></Empty>
      ) : (
        <>
          <ol className="space-y-2">
            {o.steps.map((s) => (
              <li key={s.step} className="flex items-center justify-between gap-2">
                <span className={`flex items-center gap-2 ${s.done_at ? 'text-green-800' : ''}`}>
                  <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${s.done_at ? 'bg-green-600 text-white' : 'bg-foreground/10'}`}>{s.done_at && <CheckIcon className="size-3.5" strokeWidth={3} />}</span>
                  <span className="font-medium">{s.label}</span>
                  {s.started_at && <span className="text-xs text-foreground/50">started {formatDateTime(s.started_at)}</span>}
                  {s.done_at && <span className="text-xs text-foreground/50">done {formatDateTime(s.done_at)}</span>}
                </span>
                {canTick && !s.started_at && !s.done_at && (
                  <Button variant="outline" className="min-h-9 px-3 text-xs" busy={busy} onClick={() => void run(async () => { await api.startStep(o.id, s.step); onDone() })}>Start</Button>
                )}
                {canTick && (
                  <Button variant={s.done_at ? 'ghost' : 'outline'} className="min-h-9 px-3 text-xs" busy={busy} onClick={() => void run(async () => { await api.setStepDone(o.id, s.step, !s.done_at); onDone() })}>
                    {s.done_at ? 'Undo' : 'Done'}
                  </Button>
                )}
              </li>
            ))}
          </ol>
          {o.status !== 'production' && <p className="mt-2 text-xs text-foreground/50">Steps can be ticked once production has started.</p>}
          <div className="mt-2"><ErrorBox error={error} /></div>
        </>
      )}
    </CardContent></Card>
  )
}

/** Phase 2: material usage recorded against this job (quantities only, never costs). */
function MaterialsUsedCard({ o, perms }: { o: Detail; perms: PermissionMap }) {
  const canUse = can(perms, 'inventory', 'limited') && isOpen(o.status)
  const { data: moves, reload } = useAsync(() => api.listStockMovements({ orderId: o.id }), [o.id])
  const { data: materials } = useAsync(() => (canUse ? api.listMaterials() : Promise.resolve([])), [canUse], false)
  const [adding, setAdding] = useState(false)
  if (!canUse && !moves?.length) return null
  return (
    <Card><CardHeader><CardTitle>Materials used</CardTitle><CardAction>{canUse && <Button variant="ghost" onClick={() => setAdding(true)}>+ Record usage</Button>}</CardAction></CardHeader><CardContent>
      <MovementList moves={moves ?? []} />
      {adding && <MovementModal kind="used" orderId={o.id} materials={materials ?? []} onClose={() => setAdding(false)} onDone={() => void reload()} />}
    </CardContent></Card>
  )
}
