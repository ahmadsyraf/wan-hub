// Phase 3: Staff Management. Owner sees everyone; other staff see only their own record (database RLS).
import { Avatar, PhotoEditor } from '../../components/Avatar'
import { isIdLogin, loginLabel } from '../../lib/loginId'
import { DatePicker } from '../../components/DatePicker'
import { useState } from 'react'
import { StaffHr } from './StaffHr'
import { StaffDashboard } from './StaffDashboard'
import { SalarySimulator } from './StaffPay'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useMe } from '../../auth/AuthContext'
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { ErrorBox, Loading, PageHeader } from '@/components/app'
import { api } from '../../data/api'
import { addDays, DAY_STATUS_LABELS, DAY_STATUS_TONE, hoursText, klDay, klTime, type DayRow } from '../../lib/attendance'
import { ROLE_LABELS } from '../../lib/permissions'
import { useAsync } from '../../lib/useAsync'
import { fmt12, HistoryTable, LeaveList } from '../attendance/Attendance'
import { CorrectModal, useAttendanceData } from '../attendance/AttendanceAdmin'
import { OvertimeRow } from './StaffWork'
import { EMPLOYMENT_STATUS } from '../../lib/finance'


export function StaffList() {
  const me = useMe()
  const today = klDay()
  const { staff, rows, error } = useAttendanceData(today, today)
  const { data: profiles } = useAsync(() => api.listProfiles(), [])
  const details = useAsync(() => api.listStaffDetails(), [])
  const pending = useAsync(() => api.listOvertime({ status: 'pending' }), [])
  const [q, setQ] = useState('')
  if (me.profile.role !== 'owner') return <Navigate to="/profile" replace />
  const row = (id: string) => rows?.find((r) => r.user_id === id)
  const det = (id: string) => details.data?.find((d) => d.user_id === id)
  const s = q.trim().toLowerCase()
  const list = (profiles ?? []).filter((p) => !s || p.full_name.toLowerCase().includes(s) || p.job_title.toLowerCase().includes(s)).sort((a, b) => Number(b.active) - Number(a.active) || a.full_name.localeCompare(b.full_name))
  return (
    <div className="space-y-4">
      <PageHeader title="Staff" subtitle={`${staff.length} active staff (Owner not counted) · accounts are added in Settings › Users`} />
      <ErrorBox error={error} />
      {!!pending.data?.length && (
        <Card><CardHeader><CardTitle>{`Overtime waiting for approval (${pending.data.length})`}</CardTitle></CardHeader><CardContent>
          <div className="divide-y divide-foreground/5">{pending.data.map((r) => <OvertimeRow key={r.id} r={r} isOwner showName onChange={() => void pending.reload()} />)}</div>
        </CardContent></Card>
      )}
      <StaffDashboard />
      <SalarySimulator />
      <Input className="max-w-xs" placeholder="Search name or job title" value={q} onChange={(e) => setQ(e.target.value)} />
      <Card><CardContent>
        {!profiles ? <Loading /> : (
          <div className="divide-y divide-foreground/5">
            {list.map((p) => {
              const r = row(p.id)
              return (
                <Link key={p.id} to={`/staff/${p.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 hover:bg-foreground/[0.02]">
                  <div className="flex items-center gap-3">
                    <Avatar userId={p.id} name={p.full_name} />
                    <div>
                      <div className="font-semibold">{p.full_name} {!p.active && <Badge variant="red">Deactivated</Badge>}{(() => { const st = det(p.id)?.employment_status; return st && st !== 'confirmed' ? <> <Badge variant={st === 'probation' ? 'yellow' : 'zinc'}>{EMPLOYMENT_STATUS[st]}</Badge></> : null })()}</div>
                      <div className="text-xs text-foreground/50">{det(p.id)?.employee_no ? `${det(p.id)?.employee_no} · ` : ''}{p.job_title || '–'} · {p.department || '–'} · {ROLE_LABELS[p.role]}</div>
                    </div>
                  </div>
                  {r && (
                    <div className="flex items-center gap-2 text-sm">
                      {r.in && <span className="text-foreground/60">in {fmt12(klTime(r.in.at))}</span>}
                      <Badge variant={DAY_STATUS_TONE[r.status]}>{DAY_STATUS_LABELS[r.status]}</Badge>
                    </div>
                  )}
                </Link>
              )
            })}
          </div>
        )}
      </CardContent></Card>
    </div>
  )
}

export function StaffDetail() {
  const { id = '' } = useParams()
  const me = useMe()
  const isOwner = me.profile.role === 'owner'
  if (!isOwner) return <Navigate to="/profile" replace />
  return <StaffRecord userId={id} isOwner={isOwner} />
}

function StaffRecord({ userId, isOwner }: { userId: string; isOwner: boolean }) {
  const today = klDay()
  const [from, setFrom] = useState(addDays(today, -30))
  const { data: profiles } = useAsync(() => api.listProfiles(), [])
  const { rows, closed, error, reload } = useAttendanceData(from, today, userId)
  const { data: leave, reload: reloadLeave } = useAsync(() => api.listLeave({ userId }), [userId])
  const serverSum = useAsync(() => api.getAttendanceSummary(from, today), [from])
  const { data: sites } = useAsync(() => api.listSiteCheckins({ userId, from, to: today }), [userId, from])
  const [correct, setCorrect] = useState<DayRow | null>(null)
  const p = (profiles ?? []).find((x) => x.id === userId)
  if (!profiles) return <Loading />
  if (!p) return <Empty><EmptyDescription>Staff not found.</EmptyDescription></Empty>
  const hist = (rows ?? []).filter((r) => r.status !== 'upcoming').reverse()
  const sum = (serverSum.data ?? []).find((x) => x.user_id === userId) // worked out on the server (migration 0014), same rules as the table below
  return (
    <div className="space-y-4">
      {isOwner && <div className="text-sm"><Link to="/staff" className="text-foreground/60 underline">Staff</Link> / {p.full_name}</div>}
      <PageHeader title={p.full_name} subtitle={`${p.job_title || '–'} · ${p.department || '–'} · ${ROLE_LABELS[p.role]}`} action={!p.active && <Badge variant="red">Deactivated</Badge>} />
      <ErrorBox error={error} />
      <Card><CardHeader><CardTitle>Profile</CardTitle></CardHeader><CardContent>
        {isOwner && <div className="mb-4"><PhotoEditor userId={p.id} name={p.full_name} /></div>}
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          {[[isIdLogin(p.email) ? 'Login ID' : 'Email', loginLabel(p.email)], ['Phone', p.phone || '–'], ['Access role', ROLE_LABELS[p.role]]].map(([k, v]) => (
            <div key={k}><dt className="text-xs font-semibold uppercase text-foreground/50">{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
      </CardContent></Card>
      <StaffHr userId={userId} isOwner={isOwner} role={p.role} />
      {sum && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {[['Present', sum.present], ['Late', sum.late], ['Absent', sum.absent], ['On leave', sum.on_leave], ['Worked', hoursText(sum.worked_min)]].map(([k, v]) => (
            <div key={k as string} className="rounded-2xl bg-card p-4"><div className="text-2xl font-bold">{v}</div><div className="text-sm text-foreground/60">{k}</div></div>
          ))}
        </div>
      )}
      <Card><CardHeader><CardTitle>Attendance</CardTitle><CardAction>{<DatePicker allowClosed className="w-60" label="From" value={from} max={today} onChange={(d) => setFrom(d || addDays(today, -30))} />}</CardAction></CardHeader><CardContent>
        {!rows ? <Loading /> : <HistoryTable rows={hist} onCorrect={isOwner ? setCorrect : undefined} />}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Leave</CardTitle></CardHeader><CardContent>
        <LeaveList list={leave ?? []} closed={closed} onDecide={isOwner ? (lid, ok) => void api.decideLeave(lid, ok, '').then(() => reloadLeave()) : undefined} />
      </CardContent></Card>
      {!!sites?.length && (
        <Card><CardHeader><CardTitle>Installation site check-ins</CardTitle></CardHeader><CardContent>
          <div className="divide-y divide-foreground/5 text-sm">
            {sites.map((c) => (
              <div key={c.id} className="flex justify-between py-2">
                <div>{c.work_date} · {c.kind === 'in' ? 'in' : 'out'} · <Link className="font-mono underline" to={`/orders/${c.order_id}`}>{c.order_no}</Link></div>
                <div className="text-foreground/60">{fmt12(klTime(c.at))}</div>
              </div>
            ))}
          </div>
        </CardContent></Card>
      )}
      {correct && <CorrectModal row={correct} name={p.full_name} onClose={() => setCorrect(null)} onDone={reload} />}
    </div>
  )
}

