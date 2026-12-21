// Phase 4: advanced HR on the staff record. Owner edits; staff see their own (read only).
// Salary is on the Payroll page (Owner only); only the bank details for the payment file live here.
import { DatePicker } from '../../components/DatePicker'
import { useEffect, useState } from 'react'
import { scheduleSettings } from '../../components/ScheduleDateTime'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox } from '@/components/app'
import { api } from '../../data/api'
import { daysBetween, klDay, LEAVE_PAID, LEAVE_TYPES, leaveWorkingDays, type LeaveType } from '../../lib/attendance'
import { formatDate } from '../../lib/format'
import { BANKS } from '../../lib/payroll'
import { EMPLOYMENT_STATUS, EMPLOYMENT_TYPES, type EmploymentStatus, type EmploymentType, type PerformanceRow, type StaffDetails } from '../../lib/finance'
import type { Role } from '../../lib/permissions'
import { useAction, useAsync } from '../../lib/useAsync'
import { DocumentsCard } from './StaffDocuments'
import { CareerCard } from './StaffCareer'
import { PayCard } from './StaffPay'
import { KpiCard } from './StaffKpi'
import { ReviewsCard } from './StaffReviews'
import { Link } from 'react-router-dom'
import { SkillMatrixCard } from './StaffSkills'
import { OvertimeCard, ScheduleCard } from './StaffWork'

const JOB_LABEL: Record<PerformanceRow['job_type'], string> = { design: 'Design', production: 'Production', installation: 'Installation' }

export function StaffHr({ userId, isOwner, role }: { userId: string; isOwner: boolean; role: Role }) {
  return (
    <>
      <EmploymentCard userId={userId} isOwner={isOwner} />
      <ScheduleCard userId={userId} isOwner={isOwner} />
      <LeaveBalance userId={userId} isOwner={isOwner} />
      <OvertimeCard userId={userId} isOwner={isOwner} role={role} />
      <CareerCard userId={userId} isOwner={isOwner} role={role} />
      <PayCard userId={userId} isOwner={isOwner} />
      <SkillMatrixCard userId={userId} isOwner={isOwner} role={role} />
      <TrainingCard userId={userId} isOwner={isOwner} />
      <DocumentsCard userId={userId} isOwner={isOwner} />
      <PerformanceCard userId={userId} />
      <KpiCard userId={userId} isOwner={isOwner} role={role} />
      <ReviewsCard userId={userId} isOwner={isOwner} role={role} />
      {isOwner && <div className="text-right"><Link to={`/staff/${userId}/report`} className="text-sm underline">Open printable staff report</Link></div>}
    </>
  )
}

function EmploymentCard({ userId, isOwner }: { userId: string; isOwner: boolean }) {
  const { data, reload } = useAsync(() => api.getStaffDetails(userId), [userId])
  const blank: StaffDetails = { user_id: userId, employee_no: '', employment_status: 'confirmed', end_date: null, supervisor_id: null, start_date: null, employment_type: '', emergency_contact_name: '', emergency_contact_phone: '', ic_no: '', bank_name: '', bank_account_no: '' }
  const [d, setD] = useState<StaffDetails | null>(null)
  const act = useAction()
  const names = useAsync(() => api.listStaffNames(), [], false)
  useEffect(() => setD(data ?? blank), [data]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return null
  const set = (p: Partial<StaffDetails>) => setD({ ...d, ...p })
  if (!isOwner)
    return (
      <Card><CardHeader><CardTitle>Employment</CardTitle></CardHeader><CardContent>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {[['Employee ID', d.employee_no || '–'], ['Status', EMPLOYMENT_STATUS[d.employment_status]], ['Supervisor', (names.data ?? []).find((n) => n.id === d.supervisor_id)?.full_name ?? '–'], ['Last working day', d.end_date ? formatDate(`${d.end_date}T00:00:00+08:00`) : '–'], ['Start date', d.start_date ? formatDate(`${d.start_date}T00:00:00+08:00`) : '–'], ['Type', EMPLOYMENT_TYPES[d.employment_type]], ['Emergency contact', d.emergency_contact_name || '–'], ['Emergency phone', d.emergency_contact_phone || '–'], ['IC number', d.ic_no || '–'], ['Bank', d.bank_name || '–'], ['Account number', d.bank_account_no || '–']].map(([k, v]) => (
            <div key={k}><dt className="text-xs font-semibold uppercase text-foreground/50">{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
      </CardContent></Card>
    )
  return (
    <Card><CardHeader><CardTitle>Employment</CardTitle></CardHeader><CardContent>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Employee ID" hint="Unique, e.g. WAN-001"><Input value={d.employee_no} maxLength={20} onChange={(e) => set({ employee_no: e.target.value.trim() })} /></Field>
        <Field label="Status">
          <NativeSelect value={d.employment_status} onChange={(e) => set({ employment_status: e.target.value as EmploymentStatus })}>
            {Object.entries(EMPLOYMENT_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Supervisor">
          <NativeSelect value={d.supervisor_id ?? ''} onChange={(e) => set({ supervisor_id: e.target.value || null })}>
            <option value="">–</option>
            {(names.data ?? []).filter((n) => n.id !== userId && n.active).map((n) => <option key={n.id} value={n.id}>{n.full_name}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Last working day" hint="Needed for resigned or terminated"><DatePicker allowClosed value={d.end_date ?? ''} onChange={(v) => set({ end_date: v || null })} /></Field>
        <Field label="Start date"><DatePicker value={d.start_date ?? ''} onChange={(v) => set({ start_date: v || null })} /></Field>
        <Field label="Type">
          <NativeSelect value={d.employment_type} onChange={(e) => set({ employment_type: e.target.value as EmploymentType })}>
            {Object.entries(EMPLOYMENT_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Emergency contact"><Input value={d.emergency_contact_name} onChange={(e) => set({ emergency_contact_name: e.target.value })} /></Field>
        <Field label="Emergency phone"><Input type="tel" value={d.emergency_contact_phone} onChange={(e) => set({ emergency_contact_phone: e.target.value })} /></Field>
        <Field label="IC number"><Input value={d.ic_no} placeholder="e.g. 900101-14-5678" onChange={(e) => set({ ic_no: e.target.value })} /></Field>
        <Field label="Bank (for salary)">
          <NativeSelect value={d.bank_name} onChange={(e) => set({ bank_name: e.target.value })}>
            <option value="">–</option>
            {BANKS.map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Account number"><Input inputMode="numeric" value={d.bank_account_no} onChange={(e) => set({ bank_account_no: e.target.value })} /></Field>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button variant="dark" busy={act.busy} onClick={() => void act.run(() => api.saveStaffDetails(d)).then(() => reload())}>Save</Button>
        <ErrorBox error={act.error} />
      </div>
    </CardContent></Card>
  )
}

/** Entitlement per year (entered by the Owner, no default) and what is used. */
export function LeaveBalance({ userId, isOwner }: { userId: string; isOwner: boolean }) {
  const [year, setYear] = useState(Number(klDay().slice(0, 4)))
  const ent = useAsync(() => api.listLeaveEntitlements(year, userId), [year, userId])
  const leave = useAsync(() => api.listLeave({ userId, from: `${year}-01-01`, to: `${year}-12-31` }), [year, userId])
  const { data: closed } = useAsync(() => scheduleSettings().then((s) => s.closed_dates), [], false)
  const [editing, setEditing] = useState<Record<string, string>>({})
  const act = useAction()
  const used = (type: string, status: 'approved' | 'pending') =>
    (leave.data ?? [])
      .filter((l) => l.leave_type === type && l.status === status)
      .reduce((a, l) => {
        const s = l.start_date < `${year}-01-01` ? `${year}-01-01` : l.start_date
        const e = l.end_date > `${year}-12-31` ? `${year}-12-31` : l.end_date
        return a + (daysBetween(s, e).length ? leaveWorkingDays({ start_date: s, end_date: e }, closed ?? []) : 0)
      }, 0)
  const types = Object.keys(LEAVE_TYPES) as LeaveType[]
  const shown = types.filter((t) => isOwner || (ent.data ?? []).some((e) => e.leave_type === t) || used(t, 'approved') || used(t, 'pending'))
  return (
    <Card><CardHeader><CardTitle>{`Leave balance ${year}`}</CardTitle><CardAction>{<Input className="w-24" type="number" value={year} onChange={(e) => setYear(Number(e.target.value) || year)} />}</CardAction></CardHeader><CardContent>
      {!shown.length ? <Empty><EmptyDescription>No leave entitlement set{isOwner ? '' : ' yet. Ask the Owner'}.</EmptyDescription></Empty> : (
        <div className="divide-y divide-foreground/5 text-sm">
          {shown.map((t) => {
            const e = (ent.data ?? []).find((x) => x.leave_type === t)
            const u = used(t, 'approved')
            const p = used(t, 'pending')
            return (
              <div key={t} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <div className="font-semibold">{LEAVE_TYPES[t]}</div>
                  <div className="text-xs text-foreground/50">used {u}{p ? ` · ${p} pending` : ''}{LEAVE_PAID[t] ? (e ? ` of ${e.days}` : ' · no entitlement set') : ' · deducted from salary'}</div>
                </div>
                <div className="flex items-center gap-2">
                  {e && <Badge variant={e.days - u < 0 ? 'red' : 'green'}>{e.days - u} left</Badge>}
                  {isOwner && LEAVE_PAID[t] && (
                    <>
                      <Input className="w-20" type="number" min={0} step={0.5} placeholder="days" value={editing[t] ?? (e ? String(e.days) : '')} onChange={(x) => setEditing({ ...editing, [t]: x.target.value })} />
                      <Button variant="ghost" className="min-h-9 px-2" busy={act.busy} onClick={() => { const v = editing[t] ?? (e ? String(e.days) : ''); void act.run(() => api.setLeaveEntitlement(userId, year, t, v === '' ? null : Number(v))).then(() => ent.reload()) }}>Save</Button>
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
      <p className="mt-2 text-xs text-foreground/50">Counted in working days (Fridays and public holidays not counted). The Owner sets annual and medical leave days for each person; there is no default. Emergency and unpaid leave have no balance.</p>
      <ErrorBox error={act.error} />
    </CardContent></Card>
  )
}

function TrainingCard({ userId, isOwner }: { userId: string; isOwner: boolean }) {
  const training = useAsync(() => api.listTraining(userId), [userId])
  const [t, setT] = useState({ title: '', training_date: '' })
  const act = useAction()
  return (
    <Card><CardHeader><CardTitle>Training</CardTitle></CardHeader><CardContent>
      {!training.data?.length ? <Empty><EmptyDescription>No training recorded.</EmptyDescription></Empty> : (
        <div className="divide-y divide-foreground/5 text-sm">
          {training.data.map((x) => (
            <div key={x.id} className="flex items-center justify-between gap-2 py-1.5">
              <span>{x.title}</span>
              <span className="flex items-center gap-2 text-foreground/60">{formatDate(`${x.training_date}T00:00:00+08:00`)}{isOwner && <Button variant="link" size="inline" className="text-xs" onClick={() => void act.run(() => api.deleteTraining(x.id)).then(() => training.reload())}>remove</Button>}</span>
            </div>
          ))}
        </div>
      )}
      {isOwner && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <div className="min-w-32 flex-1"><Input placeholder="Training title" value={t.title} onChange={(e) => setT({ ...t, title: e.target.value })} /></div>
          <DatePicker label="Training date" value={t.training_date} placeholder="Training date" onChange={(v) => setT({ ...t, training_date: v })} />
          <Button variant="dark" disabled={!t.title || !t.training_date} onClick={() => void act.run(() => api.addTraining({ user_id: userId, title: t.title, training_date: t.training_date, note: '' })).then((ok) => { if (ok) { setT({ title: '', training_date: '' }); void training.reload() } })}>Add</Button>
        </div>
      )}
      <ErrorBox error={act.error} />
    </CardContent></Card>
  )
}
function PerformanceCard({ userId }: { userId: string }) {
  const year = klDay().slice(0, 4)
  const [from, setFrom] = useState(`${year}-01-01`)
  const to = klDay()
  const { data, error } = useAsync(() => api.getStaffPerformance(from, to), [from, to])
  const rows = (data ?? []).filter((r) => r.user_id === userId)
  return (
    <Card><CardHeader><CardTitle>Work record</CardTitle><CardAction>{<DatePicker allowClosed className="w-60" label="From" value={from} max={to} onChange={(v) => setFrom(v || from)} />}</CardAction></CardHeader><CardContent>
      <ErrorBox error={error} />
      {!rows.length ? <Empty><EmptyDescription>No completed jobs in this period.</EmptyDescription></Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-foreground/50">
                <th className="py-2">Job type</th><th>Completed</th><th>On time</th><th>Late (customer)</th><th>Late (outside cause)</th><th>Late (other)</th><th>Taken off job</th><th>Steps done</th><th>Design errors</th><th>Confirmed issues</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-foreground/5">
              {rows.map((r) => (
                <tr key={r.job_type}>
                  <td className="py-2 font-semibold">{JOB_LABEL[r.job_type]}</td>
                  <td>{r.completed}</td>
                  <td>{r.on_time}</td>
                  <td className="text-foreground/50">{r.late_customer}</td>
                  <td className="text-foreground/50">{r.late_external}</td>
                  <td>{r.late_other}</td>
                  <td className="text-foreground/50">{r.moved_off}</td>
                  <td>{r.job_type === 'production' ? r.steps_done : '–'}</td>
                  <td>{r.job_type === 'design' ? r.revisions_own_error : '–'}</td>
                  <td>{r.issues_confirmed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-foreground/50">A factual record, not a score. Only delays the Owner or Admin confirmed are used. Jobs late because of the customer or another outside cause, and jobs the person was taken off before completion, are shown apart and do not count against them. Job counts do not show how complex each job was, so do not compare people on numbers alone.</p>
    </CardContent></Card>
  )
}




