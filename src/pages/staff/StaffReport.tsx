// Staff Management Stage C3: a printable report for one person and one month (Owner only). Use the browser's Print > Save as PDF.
import { useState } from 'react'
import { ChevronLeftIcon } from 'lucide-react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useMe } from '../../auth/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { ErrorBox, Loading } from '@/components/app'
import { api } from '../../data/api'
import { hoursText, klDay } from '../../lib/attendance'
import { COMPETENCY_LEVELS, departmentOf, skillMatrix } from '../../lib/competency'
import { formatDate } from '../../lib/format'
import { ROLE_LABELS } from '../../lib/permissions'
import { latestReviews, quarterOf } from '../../lib/review'
import { periodRange } from '../../lib/kpi'
import { useAsync } from '../../lib/useAsync'
import { kpiFor } from './kpiData'

export function StaffReport() {
  const { id = '' } = useParams()
  const me = useMe()
  const [period, setPeriod] = useState(klDay().slice(0, 7))
  const { from, to } = periodRange(period)
  const profiles = useAsync(() => api.listProfiles(), [])
  const p = (profiles.data ?? []).find((x) => x.id === id)
  const role = p?.role ?? 'production'
  const sum = useAsync(() => api.getAttendanceSummary(from, to), [period])
  const kpi = useAsync(() => (p ? kpiFor(id, p.role, from, to) : Promise.resolve(null)), [id, period, p?.id])
  const defs = useAsync(() => api.listSkillDefs(), [])
  const skills = useAsync(() => api.listSkillAssessments(id), [id])
  const reviews = useAsync(() => api.listReviews(id), [id])
  if (me.profile.role !== 'owner') return <Navigate to="/profile" replace />
  if (!profiles.data) return <Loading />
  if (!p) return <Empty><EmptyDescription>Staff member not found.</EmptyDescription></Empty>
  const s = (sum.data ?? []).find((x) => x.user_id === id)
  const matrix = skillMatrix(defs.data ?? [], skills.data ?? [], departmentOf(role)).filter((r) => r.current)
  const review = latestReviews((reviews.data ?? []).filter((r) => r.period === period || r.period === quarterOf(`${period}-01`)))[0] // the month's review, or its quarter's
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link to={`/staff/${id}`} className="inline-flex items-center gap-1 text-sm underline"><ChevronLeftIcon className="size-4" />Back</Link>
        <Input type="month" value={period} max={klDay().slice(0, 7)} onChange={(e) => e.target.value && setPeriod(e.target.value)} className="w-auto" aria-label="Month" />
        <Button variant="dark" className="ml-auto" onClick={() => window.print()}>Print / save as PDF</Button>
      </div>
      <ErrorBox error={profiles.error ?? sum.error ?? kpi.error ?? skills.error ?? reviews.error} />
      <div>
        <div className="text-xs font-semibold text-foreground/50">WAN ADVERTISING · Staff report · {period}</div>
        <h1 className="text-2xl font-semibold">{p.full_name}</h1>
        <div className="text-sm text-foreground/60">{p.job_title || '–'} · {p.department || '–'} · {ROLE_LABELS[p.role]}</div>
        <div className="text-xs text-foreground/50">Period {formatDate(`${from}T00:00:00+08:00`)} to {formatDate(`${to}T00:00:00+08:00`)}</div>
      </div>
      <Card><CardHeader><CardTitle>Attendance</CardTitle></CardHeader><CardContent>
        {!s ? <Empty><EmptyDescription>No attendance data.</EmptyDescription></Empty> : (
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
            {[['Working days', s.working_days], ['Present', s.present], ['Late', s.late], ['Absent', s.absent], ['On leave', s.on_leave], ['Worked', hoursText(s.worked_min)], ['Extra time', hoursText(s.extra_min)]].map(([k, v]) => (
              <div key={k as string}><dt className="text-xs text-foreground/50">{k}</dt><dd className="text-lg font-semibold">{v}</dd></div>
            ))}
          </dl>
        )}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>KPI</CardTitle></CardHeader><CardContent>
        {!kpi.data ? <Loading /> : !kpi.data.results.length ? <Empty><EmptyDescription>No KPIs apply.</EmptyDescription></Empty> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-foreground/50"><th className="py-1">KPI</th><th>Weight</th><th>Score</th></tr></thead>
            <tbody className="divide-y divide-foreground/5">
              {kpi.data.results.map((r) => <tr key={r.kpi.id}><td className="py-1.5">{r.kpi.name}</td><td>{r.kpi.weight}</td><td>{r.score ?? 'No data'}</td></tr>)}
              <tr className="font-semibold"><td className="py-1.5">Weighted result</td><td></td><td>{kpi.data.total ?? 'Not available'}{kpi.data.total != null && kpi.data.coverage < 1 ? ` (${Math.round(kpi.data.coverage * 100)}% of weight)` : ''}</td></tr>
            </tbody>
          </table>
        )}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Skills (latest assessment)</CardTitle></CardHeader><CardContent>
        {!matrix.length ? <Empty><EmptyDescription>No skills assessed.</EmptyDescription></Empty> : (
          <div className="grid gap-x-6 sm:grid-cols-2 text-sm">
            {matrix.map((r) => (
              <div key={r.skill.id} className="flex items-center justify-between border-b border-foreground/5 py-1">
                <span>{r.skill.name}</span>
                <span>{r.current!.level} · {COMPETENCY_LEVELS[r.current!.level]}{r.current!.target_level != null ? ` → ${r.current!.target_level}` : ''}</span>
              </div>
            ))}
          </div>
        )}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Performance review</CardTitle></CardHeader><CardContent>
        {!review ? <Empty><EmptyDescription>No review written for this month.</EmptyDescription></Empty> : (
          <div className="space-y-2 text-sm">
            <div className="flex items-center gap-2"><Badge variant="zinc">{review.period_type} {review.period}</Badge>{review.kpi_total != null && <Badge variant="zinc">KPI {review.kpi_total}</Badge>}</div>
            {([['Strengths', review.strengths], ['To improve', review.improvements], ['Goals', review.goals], ['Comment', review.comment]] as const).filter(([, t]) => t).map(([k, t]) => (
              <div key={k}><div className="text-xs font-semibold text-foreground/50">{k}</div><div className="whitespace-pre-wrap">{t}</div></div>
            ))}
          </div>
        )}
      </CardContent></Card>
      <p className="text-xs text-foreground/50">Confidential. For the Owner only. This report does not decide salary, bonus or promotion.</p>
    </div>
  )
}
