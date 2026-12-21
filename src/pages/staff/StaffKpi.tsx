// Staff Management Stage C2: configurable KPIs. The Owner sets names, weights and targets and scores manual KPIs.
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox } from '@/components/app'
import { api } from '../../data/api'
import { klDay } from '../../lib/attendance'
import { departmentOf, SKILL_DEPARTMENTS, type SkillDepartment } from '../../lib/competency'
import { AUTO_METRICS, computeKpis, kpiProblem, periodOf, periodRange, type AutoMetric, type KpiDefinition, type KpiKind, type KpiResult } from '../../lib/kpi'
import type { Role } from '../../lib/permissions'
import { useAction, useAsync } from '../../lib/useAsync'

const tone = (n: number | null) => (n == null ? 'zinc' : n >= 80 ? 'green' : n >= 60 ? 'yellow' : 'red')

export function KpiCard({ userId, isOwner, role }: { userId: string; isOwner: boolean; role: Role }) {
  const [period, setPeriod] = useState(periodOf(klDay()))
  const [manage, setManage] = useState(false)
  const defs = useAsync(() => api.listKpiDefs(), [])
  const { from, to } = periodRange(period)
  const sum = useAsync(() => api.getAttendanceSummary(from, to), [period])
  const perf = useAsync(() => api.getStaffPerformance(from, to), [period])
  const scores = useAsync(() => api.listKpiScores(userId), [userId])
  const result = computeKpis(
    defs.data ?? [],
    departmentOf(role),
    (sum.data ?? []).find((s) => s.user_id === userId),
    (perf.data ?? []).filter((r) => r.user_id === userId),
    (scores.data ?? []).filter((s) => s.period === period),
  )
  const anyWeight = (defs.data ?? []).some((d) => d.active && d.weight > 0)
  return (
    <Card><CardHeader><CardTitle>KPI</CardTitle><CardAction>{
        <div className="flex items-center gap-3">
          <Input type="month" value={period} max={periodOf(klDay())} onChange={(e) => e.target.value && setPeriod(e.target.value)} className="w-auto" aria-label="Month" />
          {isOwner && <Button variant="link" size="inline" type="button" className="text-sm" onClick={() => setManage(!manage)}>{manage ? 'Close KPI list' : 'Edit KPIs'}</Button>}
        </div>
      }</CardAction></CardHeader><CardContent>
      <ErrorBox error={defs.error ?? sum.error ?? perf.error ?? scores.error} />
      {manage && isOwner && <KpiList onChange={() => void defs.reload()} />}
      {!result.results.length ? <Empty><EmptyDescription>No KPIs apply to this person.</EmptyDescription></Empty> : (
        <div className="divide-y divide-foreground/5 text-sm">
          {result.results.map((r) => <KpiRow key={r.kpi.id} r={r} userId={userId} period={period} isOwner={isOwner} onSaved={() => void scores.reload()} />)}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-foreground/[0.03] p-3 text-sm">
        <div>
          <span className="font-semibold">Weighted result</span>
          {result.total != null && result.coverage < 1 && <span className="ml-2 text-xs text-foreground/60">based on {Math.round(result.coverage * 100)}% of the KPI weight; the rest has no data this month</span>}
        </div>
        {result.total != null ? <Badge variant={tone(result.total)}>{result.total} / 100</Badge> : <span className="text-xs text-foreground/50">{anyWeight ? 'No scores yet this month' : 'No weights set yet'}</span>}
      </div>
      <p className="mt-2 text-xs text-foreground/50">
        KPIs are a guide for the Owner, not an automatic decision. Weights and targets are set by the Owner. A KPI with no data is left out, never counted as zero.
        Delays caused by the customer or an outside cause do not count against the person. Salary, bonus and promotion are always decided by the Owner.
      </p>
    </CardContent></Card>
  )
}

function KpiRow({ r, userId, period, isOwner, onSaved }: { r: KpiResult; userId: string; period: string; isOwner: boolean; onSaved: () => void }) {
  const [score, setScore] = useState('')
  const [note, setNote] = useState('')
  const act = useAction()
  const k = r.kpi
  return (
    <div className="py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-medium">{k.name}</span>
          <span className="ml-2 text-xs text-foreground/50">{k.kind === 'auto' ? `auto · ${AUTO_METRICS[k.metric as AutoMetric].label.toLowerCase()}` : 'scored by the Owner'} · weight {k.weight}{k.kind === 'auto' && k.target < 100 ? ` · full score at ${k.target}%` : ''}</span>
        </div>
        <div className="flex items-center gap-2">
          {r.measure != null && k.kind === 'auto' && <span className="text-xs text-foreground/60">{r.measure}%</span>}
          {r.score != null ? <Badge variant={tone(r.score)}>{r.score}</Badge> : <span className="text-xs text-foreground/50">No data</span>}
          {k.weight === 0 && <span className="text-xs text-foreground/40">(not counted)</span>}
        </div>
      </div>
      {isOwner && k.kind === 'manual' && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <div className="w-28"><Field label="Score 0-100"><Input type="number" min={0} max={100} value={score} onChange={(e) => setScore(e.target.value)} /></Field></div>
          <div className="min-w-40 flex-1"><Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
          <Button variant="dark" disabled={score === ''} busy={act.busy} onClick={() => void act.run(() => api.scoreKpi({ user_id: userId, kpi_id: k.id, period, score: Number(score), note })).then((ok) => { if (ok) { setScore(''); setNote(''); onSaved() } })}>Save score</Button>
        </div>
      )}
      <ErrorBox error={act.error} />
    </div>
  )
}

/** Owner only. Everything here is a choice, not policy: names, what is measured, weights and targets. */
function KpiList({ onChange }: { onChange: () => void }) {
  const { data, reload } = useAsync(() => api.listKpiDefs(), [])
  const blank = { name: '', department: 'all' as SkillDepartment, kind: 'manual' as KpiKind, metric: null as AutoMetric | null, weight: '0', target: '100' }
  const [n, setN] = useState(blank)
  const act = useAction()
  const [edit, setEdit] = useState<Record<string, { weight: string; target: string }>>({})
  const done = () => { void reload(); onChange() }
  const save = (d: KpiDefinition, patch: Partial<{ weight: number; target: number; active: boolean }>) =>
    act.run(() => api.saveKpiDef({ id: d.id, name: d.name, department: d.department, kind: d.kind, metric: d.metric, weight: d.weight, target: d.target, sort: d.sort, active: d.active, ...patch })).then((ok) => { if (ok) { setEdit((e) => { const c = { ...e }; delete c[d.id]; return c }); done() } })
  const problem = kpiProblem({ name: n.name, kind: n.kind, metric: n.metric, weight: Number(n.weight), target: Number(n.target) })
  return (
    <div className="mb-4 space-y-3 rounded-xl border border-foreground/10 p-3">
      <div className="text-sm font-semibold">KPI list</div>
      <p className="text-xs text-foreground/50">Weights are shared out between the KPIs that apply to a person, so they do not need to add up to 100. A weight of 0 means the KPI is shown but not counted. Target is the percentage of the measure that earns a full score.</p>
      <div className="divide-y divide-foreground/5 text-sm">
        {(data ?? []).map((d) => {
          const e = edit[d.id]
          return (
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span className={d.active ? '' : 'text-foreground/40 line-through'}>{d.name} <span className="text-xs text-foreground/50">{SKILL_DEPARTMENTS[d.department]} · {d.kind === 'auto' ? AUTO_METRICS[d.metric as AutoMetric].label : 'manual'}</span></span>
              <span className="flex items-center gap-2 text-xs">
                weight <Input className="!min-h-9 w-20" type="number" min={0} value={e?.weight ?? String(d.weight)} onChange={(ev) => setEdit({ ...edit, [d.id]: { weight: ev.target.value, target: e?.target ?? String(d.target) } })} />
                {d.kind === 'auto' && <>target % <Input className="!min-h-9 w-20" type="number" min={1} max={100} value={e?.target ?? String(d.target)} onChange={(ev) => setEdit({ ...edit, [d.id]: { weight: e?.weight ?? String(d.weight), target: ev.target.value } })} /></>}
                {e && <Button variant="link" size="inline" type="button" onClick={() => void save(d, { weight: Number(e.weight), target: Number(e.target) })}>Save</Button>}
                <Button variant="link" size="inline" type="button" onClick={() => void save(d, { active: !d.active })}>{d.active ? 'Retire' : 'Bring back'}</Button>
              </span>
            </div>
          )
        })}
      </div>
      <div className="grid gap-2 sm:grid-cols-4">
        <Field label="New KPI"><Input value={n.name} placeholder="Name" onChange={(e) => setN({ ...n, name: e.target.value })} /></Field>
        <Field label="Applies to"><NativeSelect value={n.department} onChange={(e) => setN({ ...n, department: e.target.value as SkillDepartment })}>{Object.entries(SKILL_DEPARTMENTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></Field>
        <Field label="Measured by">
          <NativeSelect value={n.metric ?? ''} onChange={(e) => setN({ ...n, metric: (e.target.value || null) as AutoMetric | null, kind: e.target.value ? 'auto' : 'manual' })}>
            <option value="">Owner scores it</option>
            {Object.entries(AUTO_METRICS).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Weight"><Input type="number" min={0} value={n.weight} onChange={(e) => setN({ ...n, weight: e.target.value })} /></Field>
      </div>
      {n.metric && <p className="text-xs text-foreground/50">{AUTO_METRICS[n.metric].help}.</p>}
      <div className="flex items-center gap-3">
        <Button variant="dark" disabled={!!problem} busy={act.busy} onClick={() => void act.run(() => api.saveKpiDef({ name: n.name, department: n.department, kind: n.kind, metric: n.metric, weight: Number(n.weight), target: Number(n.target) })).then((ok) => { if (ok) { setN(blank); done() } })}>Add KPI</Button>
        <ErrorBox error={act.error} />
      </div>
    </div>
  )
}
