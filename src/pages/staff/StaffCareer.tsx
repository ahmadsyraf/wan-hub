// Staff Management Stage D: career levels. Roles never change; only the level. Criteria are the Owner's suggestions, never automatic.
import { useState } from 'react'
import { DatePicker } from '@/components/DatePicker'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox } from '@/components/app'
import { api } from '../../data/api'
import { klDay } from '../../lib/attendance'
import { averageSkill, currentLevel, levelProblem, levelsFor, monthsBetween, newestFirst, nextLevel, readiness, type CareerLevel } from '../../lib/career'
import { departmentOf, SKILL_DEPARTMENTS, type SkillDepartment } from '../../lib/competency'
import { formatDate } from '../../lib/format'
import type { Role } from '../../lib/permissions'
import { useAction, useAsync } from '../../lib/useAsync'
import { kpiFor } from './kpiData'

const dateText = (d: string) => formatDate(`${d}T00:00:00+08:00`)
const STATUS = { met: ['green', 'Met'], not_met: ['red', 'Not yet'], no_data: ['zinc', 'No data'] } as const

export function CareerCard({ userId, isOwner, role }: { userId: string; isOwner: boolean; role: Role }) {
  const today = klDay()
  const dept = departmentOf(role)
  const levels = useAsync(() => api.listCareerLevels(), [])
  const history = useAsync(() => api.listStaffLevels(userId), [userId])
  const [manage, setManage] = useState(false)
  const [f, setF] = useState({ level_id: '', effective_date: today, reason: '' })
  const act = useAction()
  const all = levels.data ?? []
  const byId = (id: string) => all.find((l) => l.id === id)
  const cur = currentLevel(history.data ?? [])
  const curLevel = cur ? byId(cur.level_id) ?? null : null
  const next = nextLevel(all, dept, curLevel)
  const evidence = useAsync(
    async () => {
      if (!isOwner || !next) return null
      const start = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 3, 1)).toISOString().slice(0, 10) // first day, 2 months back
      const [kpi, skills] = await Promise.all([kpiFor(userId, role, start, today), api.listSkillAssessments(userId)])
      return { kpi: kpi.total, skill: averageSkill(skills) }
    },
    [userId, next?.id, isOwner],
  )
  if (!isOwner && !history.data?.length) return null
  const ready = readiness(next, { monthsInLevel: cur ? monthsBetween(cur.effective_date, today) : null, kpi: evidence.data?.kpi ?? null, avgSkill: evidence.data?.skill ?? null })
  const options = levelsFor(all, dept)
  const problem = !f.level_id ? 'Choose a level' : !f.reason.trim() ? 'Please give a reason' : null
  return (
    <Card><CardHeader><CardTitle>Career level</CardTitle><CardAction>{isOwner && <Button variant="link" size="inline" type="button" className="text-sm" onClick={() => setManage(!manage)}>{manage ? 'Close level list' : 'Edit levels'}</Button>}</CardAction></CardHeader><CardContent>
      <ErrorBox error={levels.error ?? history.error} />
      {manage && isOwner && <LevelList onChange={() => void levels.reload()} />}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {curLevel && cur ? (
          <>
            <Badge variant="yellow">{curLevel.name}</Badge>
            <span className="text-foreground/60">since {dateText(cur.effective_date)} · {monthsBetween(cur.effective_date, today)} month(s)</span>
          </>
        ) : <span className="text-foreground/50">No level recorded yet.</span>}
      </div>
      {curLevel?.description && <p className="mt-1 text-xs text-foreground/60">{curLevel.description}</p>}

      {isOwner && next && (
        <div className="mt-4 rounded-xl bg-foreground/[0.03] p-3 text-sm">
          <div className="font-semibold">Next level: {next.name}</div>
          {!ready.checks.length ? <p className="text-xs text-foreground/50">No criteria set for this level. Set suggested criteria under “Edit levels”, or decide without them.</p> : (
            <div className="mt-1 divide-y divide-foreground/5">
              {ready.checks.map((c) => (
                <div key={c.key} className="flex items-center justify-between gap-2 py-1">
                  <span>{c.label}: needs {c.required}{c.key === 'months' ? ' months' : ''}</span>
                  <span className="flex items-center gap-2 text-xs text-foreground/60">{c.actual ?? '–'}<Badge variant={STATUS[c.status][0]}>{STATUS[c.status][1]}</Badge></span>
                </div>
              ))}
            </div>
          )}
          <p className="mt-2 text-xs text-foreground/50">{ready.ready ? 'All set criteria are met. ' : ''}These are suggestions to help you decide. Nothing changes until you record it below.</p>
        </div>
      )}

      {!!history.data?.length && (
        <div className="mt-4">
          <div className="text-xs font-semibold uppercase text-foreground/50">History</div>
          <ul className="mt-1 space-y-1 text-sm">
            {[...history.data].sort(newestFirst).map((h) => <li key={h.id}>{dateText(h.effective_date)}: <b>{byId(h.level_id)?.name ?? 'Level'}</b> — {h.reason}{h.approved_by_name ? <span className="text-foreground/50"> ({h.approved_by_name})</span> : null}</li>)}
          </ul>
        </div>
      )}

      {isOwner && (
        <div className="mt-4 space-y-3 border-t border-foreground/5 pt-4">
          <h3 className="text-sm font-semibold">Record a level</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Level"><NativeSelect value={f.level_id} onChange={(e) => setF({ ...f, level_id: e.target.value })}><option value="">Choose…</option>{options.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</NativeSelect></Field>
            <Field label="Effective date"><DatePicker allowClosed max={today} value={f.effective_date} onChange={(d) => setF({ ...f, effective_date: d })} /></Field>
            <Field label="Reason"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Why this change" /></Field>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="dark" busy={act.busy} disabled={!!problem} onClick={() => void act.run(() => api.setStaffLevel({ user_id: userId, ...f })).then((ok) => { if (ok) { setF({ level_id: '', effective_date: today, reason: '' }); void history.reload() } })}>Record level</Button>
            <ErrorBox error={act.error} />
          </div>
          <p className="text-xs text-foreground/50">Only you can record a level. It is added to the history and never edited. It does not change the person’s role, access or salary; pay changes are decided separately.</p>
        </div>
      )}
      {!history.data?.length && !isOwner && <Empty><EmptyDescription>No level recorded.</EmptyDescription></Empty>}
    </CardContent></Card>
  )
}

/** Owner only: level names, order and the suggested criteria. All of it is a choice, nothing is policy. */
function LevelList({ onChange }: { onChange: () => void }) {
  const { data, reload } = useAsync(() => api.listCareerLevels(), [])
  const blank = { name: '', department: 'production' as SkillDepartment, rank: '1', min_months: '', min_kpi: '', min_avg_skill: '' }
  const [n, setN] = useState(blank)
  const [edit, setEdit] = useState<Record<string, { min_months: string; min_kpi: string; min_avg_skill: string }>>({})
  const act = useAction()
  const num = (s: string) => (s.trim() === '' ? null : Number(s))
  const done = () => { void reload(); onChange() }
  const save = (l: CareerLevel, patch: Partial<CareerLevel>) =>
    act.run(() => api.saveCareerLevel({ id: l.id, department: l.department, name: l.name, rank: l.rank, description: l.description, min_months: l.min_months, min_kpi: l.min_kpi, min_avg_skill: l.min_avg_skill, active: l.active, ...patch })).then((ok) => { if (ok) { setEdit((e) => { const c = { ...e }; delete c[l.id]; return c }); done() } })
  const problem = levelProblem({ name: n.name, rank: Number(n.rank), min_months: num(n.min_months), min_kpi: num(n.min_kpi), min_avg_skill: num(n.min_avg_skill) })
  return (
    <div className="mb-4 space-y-3 rounded-xl border border-foreground/10 p-3">
      <div className="text-sm font-semibold">Level list</div>
      <p className="text-xs text-foreground/50">Criteria are optional suggestions for the level a person would move UP to. Leave a box empty to not use it. Nobody is promoted automatically.</p>
      <div className="divide-y divide-foreground/5 text-sm">
        {(data ?? []).map((l) => {
          const e = edit[l.id] ?? { min_months: l.min_months?.toString() ?? '', min_kpi: l.min_kpi?.toString() ?? '', min_avg_skill: l.min_avg_skill?.toString() ?? '' }
          const set = (p: Partial<typeof e>) => setEdit({ ...edit, [l.id]: { ...e, ...p } })
          return (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span className={l.active ? '' : 'text-foreground/40 line-through'}>{l.name} <span className="text-xs text-foreground/50">{SKILL_DEPARTMENTS[l.department]} · rank {l.rank}</span></span>
              <span className="flex flex-wrap items-center gap-2 text-xs">
                months <Input className="!min-h-9 w-16" type="number" min={0} value={e.min_months} onChange={(ev) => set({ min_months: ev.target.value })} />
                KPI <Input className="!min-h-9 w-16" type="number" min={0} max={100} value={e.min_kpi} onChange={(ev) => set({ min_kpi: ev.target.value })} />
                skill <Input className="!min-h-9 w-16" type="number" min={0} max={5} step={0.1} value={e.min_avg_skill} onChange={(ev) => set({ min_avg_skill: ev.target.value })} />
                {edit[l.id] && <Button variant="link" size="inline" type="button" onClick={() => void save(l, { min_months: num(e.min_months), min_kpi: num(e.min_kpi), min_avg_skill: num(e.min_avg_skill) })}>Save</Button>}
                <Button variant="link" size="inline" type="button" onClick={() => void save(l, { active: !l.active })}>{l.active ? 'Retire' : 'Bring back'}</Button>
              </span>
            </div>
          )
        })}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label="New level"><Input value={n.name} placeholder="Name" onChange={(e) => setN({ ...n, name: e.target.value })} /></Field>
        <Field label="Department"><NativeSelect value={n.department} onChange={(e) => setN({ ...n, department: e.target.value as SkillDepartment })}>{Object.entries(SKILL_DEPARTMENTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></Field>
        <Field label="Rank" hint="1 = lowest"><Input type="number" min={1} value={n.rank} onChange={(e) => setN({ ...n, rank: e.target.value })} /></Field>
      </div>
      <div className="flex items-center gap-3">
        <Button variant="dark" disabled={!!problem} busy={act.busy} onClick={() => void act.run(() => api.saveCareerLevel({ name: n.name, department: n.department, rank: Number(n.rank), min_months: null, min_kpi: null, min_avg_skill: null })).then((ok) => { if (ok) { setN(blank); done() } })}>Add level</Button>
        <ErrorBox error={act.error} />
      </div>
    </div>
  )
}
