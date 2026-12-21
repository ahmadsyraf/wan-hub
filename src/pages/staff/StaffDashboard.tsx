// Staff Management Stage C3: Owner dashboard, one row per person for a month. A guide, not a ranking.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Input } from '@/components/ui/input'
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { ErrorBox, Loading } from '@/components/app'
import { api } from '../../data/api'
import { klDay } from '../../lib/attendance'
import { computeKpis, periodRange } from '../../lib/kpi'
import { departmentOf } from '../../lib/competency'
import { dashboardRow, type DashboardRow } from '../../lib/review'
import { useAsync } from '../../lib/useAsync'

async function load(period: string): Promise<{ id: string; name: string; row: DashboardRow }[]> {
  const { from, to } = periodRange(period)
  const [profiles, defs, sums, perf] = await Promise.all([api.listProfiles(), api.listKpiDefs(), api.getAttendanceSummary(from, to), api.getStaffPerformance(from, to)])
  const people = profiles.filter((p) => p.active && p.role !== 'owner')
  return Promise.all(
    people.map(async (p) => {
      const [scores, skills, reviews] = await Promise.all([api.listKpiScores(p.id), api.listSkillAssessments(p.id), api.listReviews(p.id)])
      const sum = sums.find((s) => s.user_id === p.id)
      const k = computeKpis(defs, departmentOf(p.role), sum, perf.filter((r) => r.user_id === p.id), scores.filter((s) => s.period === period))
      return { id: p.id, name: p.full_name, row: dashboardRow(p.id, sum, k.total, skills, reviews) }
    }),
  )
}

export function StaffDashboard() {
  const [period, setPeriod] = useState(klDay().slice(0, 7))
  const { data, error } = useAsync(() => load(period), [period])
  return (
    <Card><CardHeader><CardTitle>Staff overview</CardTitle><CardAction>{<Input type="month" value={period} max={klDay().slice(0, 7)} onChange={(e) => e.target.value && setPeriod(e.target.value)} className="w-auto" aria-label="Month" />}</CardAction></CardHeader><CardContent>
      <ErrorBox error={error} />
      {!data ? <Loading /> : !data.length ? <Empty><EmptyDescription>No staff.</EmptyDescription></Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="text-left text-xs uppercase text-foreground/50"><th className="py-2">Name</th><th>Present</th><th>Late</th><th>Absent</th><th>KPI</th><th>Skills below target</th><th>Last review</th><th></th></tr></thead>
            <tbody className="divide-y divide-foreground/5">
              {data.map(({ id, name, row }) => (
                <tr key={id}>
                  <td className="py-2 font-medium"><Link to={`/staff/${id}`} className="hover:underline">{name}</Link></td>
                  <td title={row.present > row.working_days ? 'Includes days worked on a rest day or holiday' : undefined}>{row.present}{row.present <= row.working_days ? `/${row.working_days}` : ' (extra day)'}</td>
                  <td>{row.late || '–'}</td>
                  <td>{row.absent ? <Badge variant="red">{row.absent}</Badge> : '–'}</td>
                  <td>{row.kpi_total != null ? row.kpi_total : <span className="text-foreground/40">–</span>}</td>
                  <td>{row.gaps || '–'}</td>
                  <td>{row.last_review ?? <span className="text-foreground/40">none</span>}</td>
                  <td><Link to={`/staff/${id}/report`} className="text-xs underline">report</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-foreground/50">A guide for the Owner, not a ranking. “–” means no data, not zero. KPI is the weighted result and stays empty until weights are set. Salary, bonus and promotion are decided by the Owner.</p>
    </CardContent></Card>
  )
}
