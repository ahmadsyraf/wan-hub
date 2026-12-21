// Staff Management Stage B: working schedule history and overtime requests on a staff record.
// Staff see their own and can ask for overtime; the Owner sets schedules and decides overtime.
import { useState } from 'react'
import { DatePicker } from '../../components/DatePicker'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox } from '@/components/app'
import { api } from '../../data/api'
import { klDay } from '../../lib/attendance'
import { formatDate } from '../../lib/format'
import type { Role } from '../../lib/permissions'
import { daysText, minutesText, OVERTIME_STATUS_LABELS, WEEKDAYS, type OvertimeRequest } from '../../lib/staffmgmt'
import { useAction, useAsync } from '../../lib/useAsync'

const hhmm = (t: string) => t.slice(0, 5)

export function ScheduleCard({ userId, isOwner }: { userId: string; isOwner: boolean }) {
  const { data, reload } = useAsync(() => api.listSchedules(userId), [userId])
  const today = klDay()
  const [f, setF] = useState({ effective_from: today, work_days: [1, 2, 3, 4, 6] as number[], start_time: '09:00', end_time: '18:00', note: '' })
  const act = useAction()
  const current = (data ?? []).find((s) => s.effective_from <= today)
  const toggle = (d: number) => setF({ ...f, work_days: f.work_days.includes(d) ? f.work_days.filter((x) => x !== d) : [...f.work_days, d] })
  return (
    <Card><CardHeader><CardTitle>Working schedule</CardTitle></CardHeader><CardContent>
      {!data?.length ? <Empty><EmptyDescription>No personal schedule set. The company hours in Settings › Schedule apply.</EmptyDescription></Empty> : (
        <div className="divide-y divide-foreground/5 text-sm">
          {data.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <div className="font-semibold">{daysText(s.work_days)} · {hhmm(s.start_time)} to {hhmm(s.end_time)}</div>
                <div className="text-xs text-foreground/50">from {formatDate(`${s.effective_from}T00:00:00+08:00`)}{s.note ? ` · ${s.note}` : ''}</div>
              </div>
              {s.id === current?.id ? <Badge variant="green">Current</Badge> : s.effective_from > today ? <Badge variant="yellow">Upcoming</Badge> : <Badge variant="zinc">Earlier</Badge>}
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-xs text-foreground/50">This is a record of the agreed schedule. Lateness and absence are still worked out from the company hours (Settings › Schedule) until the Owner decides otherwise.</p>
      {isOwner && (
        <div className="mt-4 space-y-3 border-t border-foreground/5 pt-4">
          <h3 className="text-sm font-semibold">Add a schedule (earlier ones are kept)</h3>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Starts on"><DatePicker allowClosed value={f.effective_from} onChange={(v) => setF({ ...f, effective_from: v || today })} /></Field>
            <Field label="Start time"><Input type="time" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} /></Field>
            <Field label="End time"><Input type="time" value={f.end_time} onChange={(e) => setF({ ...f, end_time: e.target.value })} /></Field>
            <Field label="Note"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          </div>
          <div className="flex flex-wrap gap-2">
            {Object.entries(WEEKDAYS).map(([d, l]) => (
              <button key={d} type="button" aria-pressed={f.work_days.includes(Number(d))} onClick={() => toggle(Number(d))}
                className={`min-h-9 rounded-xl px-3 text-sm font-semibold ${f.work_days.includes(Number(d)) ? 'bg-black text-brand-yellow' : 'bg-foreground/5'}`}>{l}</button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <Button variant="dark" busy={act.busy} onClick={() => void act.run(() => api.setSchedule({ user_id: userId, ...f })).then((ok) => { if (ok) void reload() })}>Save schedule</Button>
            <ErrorBox error={act.error} />
          </div>
        </div>
      )}
    </CardContent></Card>
  )
}

export function OvertimeRow({ r, isOwner, onChange, showName }: { r: OvertimeRequest; isOwner: boolean; onChange: () => void; showName?: boolean }) {
  const [mins, setMins] = useState(String(r.requested_min))
  const [note, setNote] = useState('')
  const act = useAction()
  const tone = r.status === 'approved' ? 'green' : r.status === 'pending' ? 'yellow' : r.status === 'rejected' ? 'red' : 'zinc'
  return (
    <div className="py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-semibold">{showName && r.user_name ? `${r.user_name} · ` : ''}{formatDate(`${r.work_date}T00:00:00+08:00`)} · asked {minutesText(r.requested_min)}</div>
          <div className="text-xs text-foreground/50">{r.reason}{r.status === 'approved' && r.approved_min != null ? ` · approved ${minutesText(r.approved_min)}` : ''}{r.decision_note ? ` · "${r.decision_note}"` : ''}</div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={tone}>{OVERTIME_STATUS_LABELS[r.status]}</Badge>
          {!isOwner && r.status === 'pending' && <Button variant="ghost" className="min-h-9 px-2" busy={act.busy} onClick={() => void act.run(() => api.cancelOvertime(r.id)).then((ok) => { if (ok) onChange() })}>Cancel</Button>}
        </div>
      </div>
      {isOwner && r.status === 'pending' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input className="w-24" type="number" min={0} max={720} step={15} aria-label="Approved minutes" value={mins} onChange={(e) => setMins(e.target.value)} />
          <span className="text-xs text-foreground/50">minutes</span>
          <Input className="max-w-48" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button variant="dark" className="min-h-9" busy={act.busy} onClick={() => void act.run(() => api.decideOvertime(r.id, true, Number(mins), note)).then((ok) => { if (ok) onChange() })}>Approve</Button>
          <Button variant="ghost" className="min-h-9" busy={act.busy} onClick={() => void act.run(() => api.decideOvertime(r.id, false, null, note)).then((ok) => { if (ok) onChange() })}>Reject</Button>
        </div>
      )}
      <ErrorBox error={act.error} />
    </div>
  )
}

export function OvertimeCard({ userId, isOwner, role }: { userId: string; isOwner: boolean; role: Role }) {
  const { data, reload } = useAsync(() => api.listOvertime({ userId }), [userId])
  const today = klDay()
  const [f, setF] = useState({ work_date: today, hours: '1', reason: '' })
  const act = useAction()
  // Overtime is for Production & Installation and Designer staff (Owner decision, 21 Dec 2026).
  const eligible = role === 'production' || role === 'designer'
  if (!eligible && !data?.length) return null
  return (
    <Card><CardHeader><CardTitle>Overtime</CardTitle></CardHeader><CardContent>
      {!data?.length ? <Empty><EmptyDescription>No overtime requests.</EmptyDescription></Empty> : <div className="divide-y divide-foreground/5">{data.map((r) => <OvertimeRow key={r.id} r={r} isOwner={isOwner} onChange={() => void reload()} />)}</div>}
      {eligible && (
        <div className="mt-4 space-y-3 border-t border-foreground/5 pt-4">
          <h3 className="text-sm font-semibold">{isOwner ? 'Record overtime for this person' : 'Ask for overtime'}</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Day"><DatePicker allowClosed value={f.work_date} max={today} onChange={(v) => setF({ ...f, work_date: v || today })} /></Field>
            <Field label="Hours"><Input type="number" min={0.25} max={12} step={0.25} value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></Field>
            <Field label="Reason"><Input value={f.reason} placeholder="e.g. finish signboard for tomorrow" onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="dark" busy={act.busy} onClick={() => void act.run(() => api.requestOvertime(f.work_date, Math.round(Number(f.hours) * 60), f.reason, userId)).then((ok) => { if (ok) { setF({ ...f, reason: '' }); void reload() } })}>Send request</Button>
            <ErrorBox error={act.error} />
          </div>
        </div>
      )}
      <p className="mt-2 text-xs text-foreground/50">For Production &amp; Installation and Designer staff (for example night installations). The Owner approves every request. Approved hours appear as a suggestion on the payslip, which the Owner can change.</p>
    </CardContent></Card>
  )
}
