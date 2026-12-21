// Order page pieces added by migration 0011: delays with a cause and confirmation, work issues, deadline history.
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox } from '@/components/app'
import { api } from '../../data/api'
import { durationText, formatDateTime, fromLocalInput } from '../../lib/format'
import { activeOf, labelOf } from '../../lib/lookups'
import { can, type PermissionMap } from '../../lib/permissions'
import { DELAY_STAGES, type DelayStage, type LookupOption, type OrderDetail as Detail, type StaffName, type WorkIssue } from '../../lib/types'
import { useAction } from '../../lib/useAsync'
import { isOpen } from '../../lib/workflow'

const tone = (s: 'pending' | 'confirmed' | 'rejected') => (s === 'confirmed' ? 'green' : s === 'rejected' ? 'red' : 'yellow')
const statusLabel = { pending: 'Waiting for Owner or Admin', confirmed: 'Confirmed', rejected: 'Rejected' } as const

export function DelayModal({ open, onClose, o, lookups, staff, onDone }: { open: boolean; onClose: () => void; o: Detail; lookups: LookupOption[]; staff: StaffName[]; onDone: () => void }) {
  const causes = activeOf(lookups, 'delay_cause')
  const [cause, setCause] = useState('customer_approval')
  const [stage, setStage] = useState<DelayStage | ''>('')
  const [note, setNote] = useState('')
  const [started, setStarted] = useState('')
  const [ended, setEnded] = useState('')
  const [who, setWho] = useState('')
  const { busy, error, run } = useAction()
  const party = lookups.find((l) => l.list === 'delay_cause' && l.key === cause)?.attrs.party
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}><DialogContent><DialogHeader><DialogTitle>Report a delay</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <Field label="What caused it?">
          <NativeSelect value={cause} onChange={(e) => setCause(e.target.value)}>
            {causes.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Stage" hint="Leave on Automatic to use the stage the order is in now">
          <NativeSelect value={stage} onChange={(e) => setStage(e.target.value as DelayStage | '')}>
            <option value="">Automatic</option>
            {Object.entries(DELAY_STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </NativeSelect>
        </Field>
        {party === 'employee' && (
          <Field label="Which staff member?" hint="Optional">
            <NativeSelect value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Not named</option>
              {staff.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
            </NativeSelect>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Field label="Started" hint="Blank = now"><Input type="datetime-local" value={started} onChange={(e) => setStarted(e.target.value)} /></Field>
          <Field label="Ended" hint="Blank = still going"><Input type="datetime-local" value={ended} onChange={(e) => setEnded(e.target.value)} /></Field>
        </div>
        <Field label="Details (required)">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <p className="text-xs text-foreground/50">A delay only counts in anyone&apos;s work record after the Owner or an Admin confirms it. Reported by Owner or Admin counts straight away.</p>
        <ErrorBox error={error} />
        <Button busy={busy} disabled={!note.trim()} onClick={() =>
            void run(async () => {
              await api.recordDelay(o.id, { reason: cause, note, stage: stage || undefined, started_at: fromLocalInput(started), ended_at: fromLocalInput(ended), responsible_user_id: who || null })
              setNote('')
              setStarted('')
              setEnded('')
              onClose()
              onDone()
            })
          }>
          Save delay
        </Button>
      </div>
    </DialogContent></Dialog>
  )
}

function DecisionButtons({ onDecide }: { onDecide: (confirm: boolean, note: string) => Promise<void> }) {
  const [rejecting, setRejecting] = useState(false)
  const [note, setNote] = useState('')
  const { busy, error, run } = useAction()
  return (
    <div className="mt-2">
      {rejecting ? (
        <div className="space-y-2">
          <Textarea rows={2} placeholder="Why is it rejected?" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex gap-2">
            <Button variant="outline" busy={busy} disabled={!note.trim()} onClick={() => void run(async () => { await onDecide(false, note) })}>Reject</Button>
            <Button variant="ghost" onClick={() => setRejecting(false)}>Back</Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button className="min-h-9 px-3 text-xs" busy={busy} onClick={() => void run(async () => { await onDecide(true, '') })}>Confirm</Button>
          <Button variant="ghost" className="min-h-9 px-3 text-xs" onClick={() => setRejecting(true)}>Reject</Button>
        </div>
      )}
      <ErrorBox error={error} />
    </div>
  )
}

export function DelaysCard({ o, perms, lookups, staff, userId, onDone }: { o: Detail; perms: PermissionMap; lookups: LookupOption[]; staff: StaffName[]; userId: string; onDone: () => void }) {
  const mgr = can(perms, 'orders', 'manage')
  const { busy, error, run } = useAction()
  const name = (id: string | null) => staff.find((s) => s.id === id)?.full_name ?? ''
  if (o.delays.length === 0) return null
  return (
    <Card><CardHeader><CardTitle>Delays</CardTitle></CardHeader><CardContent>
      <ul className="divide-y divide-foreground/5 text-sm">
        {o.delays.map((d) => {
          const end = d.ended_at ? new Date(d.ended_at).getTime() : null
          return (
            <li key={d.id} className="py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{labelOf(lookups, 'delay_cause', d.cause)}</span>
                <Badge variant={tone(d.status)}>{statusLabel[d.status]}</Badge>
                <Badge variant="zinc">{DELAY_STAGES[d.stage]}</Badge>
              </div>
              <div className="mt-1 whitespace-pre-wrap text-foreground/80">{d.note}</div>
              <div className="text-xs text-foreground/50">
                {formatDateTime(d.started_at)} {end ? `→ ${formatDateTime(d.ended_at)} (${durationText(end - new Date(d.started_at).getTime())})` : '→ still going'}
                {d.responsible_user_id ? ` · ${name(d.responsible_user_id)}` : ''}
              </div>
              {d.decision_note && <div className="text-xs text-foreground/60">Decision note: {d.decision_note}</div>}
              {!d.ended_at && isOpen(o.status) && (d.logged_by === userId || mgr) && (
                <Button variant="ghost" className="mt-1 min-h-9 px-3 text-xs" busy={busy} onClick={() => void run(async () => { await api.endDelay(d.id); onDone() })}>It has ended now</Button>
              )}
              {mgr && d.status === 'pending' && <DecisionButtons onDecide={async (c, n) => { await api.decideDelay(d.id, c, n); onDone() }} />}
            </li>
          )
        })}
      </ul>
      <ErrorBox error={error} />
    </CardContent></Card>
  )
}

export function RecordIssueModal({ open, onClose, o, lookups, staff, onDone }: { open: boolean; onClose: () => void; o: Detail; lookups: LookupOption[]; staff: StaffName[]; onDone: () => void }) {
  const types = activeOf(lookups, 'issue_type')
  const [type, setType] = useState('rework')
  const [text, setText] = useState('')
  const [who, setWho] = useState('')
  const [qty, setQty] = useState('')
  const [mat, setMat] = useState('')
  const { busy, error, run } = useAction()
  const [materials, setMaterials] = useState<{ id: string; name: string; unit: string }[] | null>(null)
  const isWaste = type === 'wastage'
  useEffect(() => {
    if (!open || !isWaste || materials !== null) return
    let live = true
    api.listMaterials().then((m) => live && setMaterials(m.map((x) => ({ id: x.id, name: x.name, unit: x.unit })))).catch(() => live && setMaterials([]))
    return () => { live = false }
  }, [open, isWaste, materials])
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}><DialogContent><DialogHeader><DialogTitle>Record a work issue</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <Field label="Type">
          <NativeSelect value={type} onChange={(e) => setType(e.target.value)}>
            {types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </NativeSelect>
        </Field>
        <Field label="What happened? (required)">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {isWaste && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Material">
              <NativeSelect value={mat} onChange={(e) => setMat(e.target.value)}>
                <option value="">Choose…</option>
                {(materials ?? []).map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}
              </NativeSelect>
            </Field>
            <Field label="Quantity wasted"><Input type="number" min={0} step="any" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          </div>
        )}
        <Field label="Who was responsible?" hint="Optional. Only the Owner, Admin and that person see it, and only a confirmed issue shows in their record.">
          <NativeSelect value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Not named</option>
            {staff.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
          </NativeSelect>
        </Field>
        <ErrorBox error={error} />
        <Button busy={busy} disabled={!text.trim() || (isWaste && (!mat || !(Number(qty) > 0)))} onClick={() =>
            void run(async () => {
              await api.recordIssue({ order_id: o.id, issue_type: type, description: text, responsible_user_id: who || null, material_id: isWaste ? mat : null, quantity: isWaste ? Number(qty) : null })
              setText('')
              setWho('')
              onClose()
              onDone()
            })
          }>
          Save issue
        </Button>
      </div>
    </DialogContent></Dialog>
  )
}

export function IssuesCard({ o, perms, lookups, staff, onDone }: { o: Detail; perms: PermissionMap; lookups: LookupOption[]; staff: StaffName[]; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const mgr = can(perms, 'orders', 'manage')
  const name = (id: string | null) => staff.find((s) => s.id === id)?.full_name ?? ''
  const row = (w: WorkIssue) => (
    <li key={w.id} className="py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{labelOf(lookups, 'issue_type', w.issue_type)}</span>
        <Badge variant={tone(w.status)}>{statusLabel[w.status]}</Badge>
      </div>
      <div className="mt-1 whitespace-pre-wrap text-foreground/80">{w.description}</div>
      <div className="text-xs text-foreground/50">{formatDateTime(w.recorded_at)}{w.responsible_user_id ? ` · ${name(w.responsible_user_id)}` : ''}{w.quantity ? ` · ${w.quantity} wasted` : ''}</div>
      {w.decision_note && <div className="text-xs text-foreground/60">Decision note: {w.decision_note}</div>}
      {mgr && w.status === 'pending' && <DecisionButtons onDecide={async (c, n) => { await api.decideIssue(w.id, c, n); onDone() }} />}
    </li>
  )
  return (
    <Card><CardHeader><CardTitle>Work issues</CardTitle><CardAction>{isOpen(o.status) && <Button variant="ghost" onClick={() => setOpen(true)}>+ Record issue</Button>}</CardAction></CardHeader><CardContent>
      {o.issues.length === 0 ? <Empty><EmptyDescription>No issues recorded.</EmptyDescription></Empty> : <ul className="divide-y divide-foreground/5 text-sm">{o.issues.map(row)}</ul>}
      <p className="mt-2 text-xs text-foreground/50">Quality checks, rework, errors, wastage, installation problems, safety and complaints. An issue shows in someone&apos;s work record only after the Owner or an Admin confirms it.</p>
      {open && <RecordIssueModal open onClose={() => setOpen(false)} o={o} lookups={lookups} staff={staff} onDone={onDone} />}
    </CardContent></Card>
  )
}

export function DeadlineHistory({ o, lookups, staff }: { o: Detail; lookups: LookupOption[]; staff: StaffName[] }) {
  if (o.deadline_changes.length === 0) return null
  const name = (id: string | null) => staff.find((s) => s.id === id)?.full_name ?? ''
  return (
    <div className="mt-3 rounded-xl bg-foreground/[0.03] p-3 text-xs">
      <div className="mb-1 font-semibold uppercase text-foreground/50">Deadline history</div>
      <div>Original: {formatDateTime(o.original_deadline ?? null)}</div>
      {o.deadline_changes.map((c) => (
        <div key={c.id}>
          {formatDateTime(c.old_deadline)} → <b>{formatDateTime(c.new_deadline)}</b> · {labelOf(lookups, 'deadline_reason', c.reason)}{c.note ? ` (${c.note})` : ''} · {name(c.changed_by)} · {formatDateTime(c.changed_at)}
        </div>
      ))}
    </div>
  )
}
