// Staff Management Stage E: salary history, bonuses, salary bands and the increment simulator.
// The Owner types every figure. Recording a change is the Owner's approval; payslips are not changed by it.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { DatePicker } from '@/components/DatePicker'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox, Loading } from '@/components/app'
import { api } from '../../data/api'
import { klDay } from '../../lib/attendance'
import { currentLevel } from '../../lib/career'
import { BAND_LABEL, bandProblem, bandStatus, bonusProblem, changeProblem, money, SALARY_KINDS, salaryOn, simulate, type BandStatus, type SalaryKind } from '../../lib/compensation'
import { SKILL_DEPARTMENTS } from '../../lib/competency'
import { formatDate } from '../../lib/format'
import { useAction, useAsync } from '../../lib/useAsync'

const dateText = (d: string) => formatDate(`${d}T00:00:00+08:00`)
const BAND_TONE: Record<BandStatus, 'zinc' | 'green' | 'yellow' | 'red'> = { no_band: 'zinc', below: 'yellow', within: 'green', above: 'red' }

/** On the staff record. Staff see their own history and bonuses only. */
export function PayCard({ userId, isOwner }: { userId: string; isOwner: boolean }) {
  const today = klDay()
  const changes = useAsync(() => api.listSalaryChanges(userId), [userId])
  const bonuses = useAsync(() => api.listBonuses(userId), [userId])
  const levels = useAsync(() => api.listCareerLevels(), [])
  const bands = useAsync(() => (isOwner ? api.listSalaryBands() : Promise.resolve([])), [isOwner])
  const staffLevels = useAsync(() => api.listStaffLevels(userId), [userId])
  const [c, setC] = useState({ kind: 'increment' as SalaryKind, effective_date: today, amount: '', level_id: '', reason: '' })
  const [b, setB] = useState({ awarded_on: today, amount: '', reason: '' })
  const act = useAction()
  const bAct = useAction()
  if (!isOwner && !changes.data?.length && !bonuses.data?.length) return null
  const cur = salaryOn(changes.data ?? [], today)
  const level = currentLevel(staffLevels.data ?? [])
  const band = (bands.data ?? []).find((x) => x.level_id === level?.level_id)
  const lvlName = (id: string | null) => (levels.data ?? []).find((l) => l.id === id)?.name
  const cProblem = changeProblem({ new_amount: Number(c.amount), reason: c.reason, effective_date: c.effective_date }, today)
  const bProblem = bonusProblem({ amount: Number(b.amount), reason: b.reason, awarded_on: b.awarded_on }, today)
  return (
    <Card><CardHeader><CardTitle>Salary and bonus</CardTitle></CardHeader><CardContent>
      <ErrorBox error={changes.error ?? bonuses.error} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {cur ? <><span className="text-lg font-semibold">{money(cur.new_amount)}</span><span className="text-foreground/60">since {dateText(cur.effective_date)}</span></> : <span className="text-foreground/50">No salary recorded.</span>}
        {isOwner && cur && <Badge variant={BAND_TONE[bandStatus(cur.new_amount, band)]}>{BAND_LABEL[bandStatus(cur.new_amount, band)]}</Badge>}
      </div>
      {isOwner && band && <p className="text-xs text-foreground/50">Band for this level: {money(band.min_salary)} to {money(band.max_salary)}.</p>}

      {!!changes.data?.length && (
        <div className="mt-3">
          <div className="text-xs font-semibold uppercase text-foreground/50">Salary history</div>
          <ul className="mt-1 space-y-1 text-sm">
            {changes.data.map((x) => (
              <li key={x.id}>
                {dateText(x.effective_date)}: <b>{SALARY_KINDS[x.kind]}</b> {x.old_amount != null ? `${money(x.old_amount)} → ` : ''}{money(x.new_amount)}{lvlName(x.level_id) ? ` (${lvlName(x.level_id)})` : ''} — {x.reason}
                {x.effective_date > today && <Badge variant="yellow">scheduled</Badge>}
                {x.approved_by_name && <span className="text-foreground/50"> ({x.approved_by_name})</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!!bonuses.data?.length && (
        <div className="mt-3">
          <div className="text-xs font-semibold uppercase text-foreground/50">Bonuses</div>
          <ul className="mt-1 space-y-1 text-sm">{bonuses.data.map((x) => <li key={x.id}>{dateText(x.awarded_on)}: <b>{money(x.amount)}</b> — {x.reason}{x.approved_by_name && <span className="text-foreground/50"> ({x.approved_by_name})</span>}</li>)}</ul>
        </div>
      )}

      {isOwner && (
        <>
          <div className="mt-4 space-y-3 border-t border-foreground/5 pt-4">
            <h3 className="text-sm font-semibold">Record a salary change</h3>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Type"><NativeSelect value={c.kind} onChange={(e) => setC({ ...c, kind: e.target.value as SalaryKind })}>{Object.entries(SALARY_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></Field>
              <Field label="New salary (RM)"><Input type="number" min={0} step="0.01" value={c.amount} onChange={(e) => setC({ ...c, amount: e.target.value })} /></Field>
              <Field label="Effective date"><DatePicker allowClosed value={c.effective_date} onChange={(d) => setC({ ...c, effective_date: d })} /></Field>
              <Field label="Level (optional)"><NativeSelect value={c.level_id} onChange={(e) => setC({ ...c, level_id: e.target.value })}><option value="">–</option>{(levels.data ?? []).filter((l) => l.active).map((l) => <option key={l.id} value={l.id}>{SKILL_DEPARTMENTS[l.department]} · {l.name}</option>)}</NativeSelect></Field>
            </div>
            <Field label="Reason"><Input value={c.reason} onChange={(e) => setC({ ...c, reason: e.target.value })} /></Field>
            <div className="flex items-center gap-3">
              <Button variant="dark" busy={act.busy} disabled={!!cProblem} onClick={() => void act.run(() => api.recordSalaryChange({ user_id: userId, effective_date: c.effective_date, new_amount: Number(c.amount), kind: c.kind, level_id: c.level_id || null, reason: c.reason })).then((ok) => { if (ok) { setC({ ...c, amount: '', reason: '' }); void changes.reload() } })}>Approve and record</Button>
              <ErrorBox error={act.error} />
            </div>
            <p className="text-xs text-foreground/50">Recording is your approval. It is added to the history and never edited or deleted. It does not change any payslip: enter the basic pay on the payslip as usual. A date in the future is kept as scheduled.</p>
          </div>
          <div className="mt-4 space-y-3 border-t border-foreground/5 pt-4">
            <h3 className="text-sm font-semibold">Record a bonus</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Amount (RM)"><Input type="number" min={0} step="0.01" value={b.amount} onChange={(e) => setB({ ...b, amount: e.target.value })} /></Field>
              <Field label="Date"><DatePicker allowClosed max={today} value={b.awarded_on} onChange={(d) => setB({ ...b, awarded_on: d })} /></Field>
              <Field label="Reason"><Input value={b.reason} onChange={(e) => setB({ ...b, reason: e.target.value })} /></Field>
            </div>
            <div className="flex items-center gap-3">
              <Button variant="dark" busy={bAct.busy} disabled={!!bProblem} onClick={() => void bAct.run(() => api.recordBonus({ user_id: userId, awarded_on: b.awarded_on, amount: Number(b.amount), reason: b.reason })).then((ok) => { if (ok) { setB({ ...b, amount: '', reason: '' }); void bonuses.reload() } })}>Approve and record</Button>
              <ErrorBox error={bAct.error} />
            </div>
          </div>
        </>
      )}
    </CardContent></Card>
  )
}

/** Owner only, on the Staff list: what-if increments and the salary bands. Nothing is saved from the table. */
export function SalarySimulator() {
  const today = klDay()
  const [open, setOpen] = useState(false)
  const data = useAsync(async () => {
    const [profiles, changes, bands, levels] = await Promise.all([api.listProfiles(), api.listAllSalaryChanges(), api.listSalaryBands(), api.listCareerLevels()])
    const people = profiles.filter((p) => p.active && p.role !== 'owner')
    const hist = await Promise.all(people.map((p) => api.listStaffLevels(p.id)))
    return { people, changes, bands, levels, levelOf: new Map(people.map((p, i) => [p.id, currentLevel(hist[i])?.level_id ?? null])) }
  }, [open], false)
  const [pct, setPct] = useState<Record<string, string>>({})
  const [bandEdit, setBandEdit] = useState<Record<string, { min: string; max: string }>>({})
  const act = useAction()
  const d = open ? data.data : null
  const sim = d && simulate(d.people.map((p) => ({ user_id: p.id, current: salaryOn(d.changes.filter((c) => c.user_id === p.id), today)?.new_amount ?? null, pct: pct[p.id] ? Number(pct[p.id]) : null, band: d.bands.find((b) => b.level_id === d.levelOf.get(p.id)) })))
  return (
    <Card><CardHeader><CardTitle>Increment simulator</CardTitle><CardAction>{<Button variant="link" size="inline" type="button" className="text-sm" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Open'}</Button>}</CardAction></CardHeader><CardContent>
      {!open ? <p className="text-sm text-foreground/60">Try a percentage for each person and see the cost and whether it stays inside the salary band. Nothing is saved.</p> : !d || !sim ? <Loading /> : (
        <>
          <ErrorBox error={data.error} />
          {!d.people.length ? <Empty><EmptyDescription>No staff.</EmptyDescription></Empty> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead><tr className="text-left text-xs uppercase text-foreground/50"><th className="py-2">Name</th><th>Level</th><th>Current</th><th>Increase %</th><th>New</th><th>Extra / month</th><th>Band</th></tr></thead>
                <tbody className="divide-y divide-foreground/5">
                  {sim.rows.map((r) => {
                    const p = d.people.find((x) => x.id === r.user_id)!
                    return (
                      <tr key={r.user_id}>
                        <td className="py-2 font-medium"><Link to={`/staff/${r.user_id}`} className="hover:underline">{p.full_name}</Link></td>
                        <td>{d.levels.find((l) => l.id === d.levelOf.get(r.user_id))?.name ?? <span className="text-foreground/40">–</span>}</td>
                        <td>{r.current != null ? money(r.current) : <span className="text-foreground/40">not recorded</span>}</td>
                        <td><Input className="!min-h-9 w-20" type="number" step="0.1" disabled={r.current == null} value={pct[r.user_id] ?? ''} onChange={(e) => setPct({ ...pct, [r.user_id]: e.target.value })} /></td>
                        <td>{r.proposed != null ? money(r.proposed) : '–'}</td>
                        <td>{r.extra ? money(r.extra) : '–'}</td>
                        <td><Badge variant={BAND_TONE[r.status]}>{BAND_LABEL[r.status]}</Badge></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-2 rounded-xl bg-foreground/[0.03] p-3 text-sm">Extra cost: <b>{money(sim.extraMonthly)}</b> a month, <b>{money(sim.extraYearly)}</b> a year (before EPF, SOCSO and EIS).</div>
          <p className="mt-2 text-xs text-foreground/50">You choose every percentage; none is suggested. To make a change real, open the person and use “Record a salary change”.</p>

          <div className="mt-4 space-y-2 border-t border-foreground/5 pt-4">
            <h3 className="text-sm font-semibold">Salary bands</h3>
            <ErrorBox error={act.error} />
            <div className="divide-y divide-foreground/5 text-sm">
              {d.levels.filter((l) => l.active).map((l) => {
                const cur = d.bands.find((b) => b.level_id === l.id)
                const e = bandEdit[l.id] ?? { min: cur?.min_salary.toString() ?? '', max: cur?.max_salary.toString() ?? '' }
                const problem = bandProblem(Number(e.min), Number(e.max))
                return (
                  <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <span>{l.name} <span className="text-xs text-foreground/50">{SKILL_DEPARTMENTS[l.department]}</span></span>
                    <span className="flex items-center gap-2 text-xs">
                      from RM <Input className="!min-h-9 w-24" type="number" min={0} value={e.min} onChange={(ev) => setBandEdit({ ...bandEdit, [l.id]: { ...e, min: ev.target.value } })} />
                      to RM <Input className="!min-h-9 w-24" type="number" min={0} value={e.max} onChange={(ev) => setBandEdit({ ...bandEdit, [l.id]: { ...e, max: ev.target.value } })} />
                      {bandEdit[l.id] && <Button variant="link" size="inline" type="button" disabled={!!problem} onClick={() => void act.run(() => api.saveSalaryBand({ level_id: l.id, min_salary: Number(e.min), max_salary: Number(e.max) })).then((ok) => { if (ok) { setBandEdit((x) => { const c = { ...x }; delete c[l.id]; return c }); void data.reload() } })}>Save</Button>}
                    </span>
                  </div>
                )
              })}
            </div>
            <p className="text-xs text-foreground/50">A band is only a reference range you set yourself for each level. It never blocks or changes a salary.</p>
          </div>
        </>
      )}
    </CardContent></Card>
  )
}
