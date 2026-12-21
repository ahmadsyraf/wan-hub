// Payslips. Owner: enter each person's pay per month, download the bank payment file, mark paid.
// Staff: see and download their own payslips once marked paid. The database enforces both (migration 0009).
// The HUB never calculates KWSP, PERKESO, EIS or PCB and never sends money.
import { useState } from 'react'
import { CheckIcon, CopyIcon, XIcon } from 'lucide-react'
import { useMe } from '../../auth/AuthContext'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox, Loading, PageHeader } from '@/components/app'
import { api } from '../../data/api'
import { addDays, isUnpaidLeave, klDay, summarise } from '../../lib/attendance'
import { formatDate, formatRM } from '../../lib/format'
import type { StaffDetails } from '../../lib/finance'
import {
  bankFileCsv,
  bankFileRows,
  checkPayslip,
  computePay,
  copyPayslip,
  emptyPayslip,
  periodLabel,
  STATUTORY_FIELDS,
  DAILY_RATE_DIVISOR,
  withAttendanceDeduction,
  NORMAL_HOURS,
  overtimeFromRequests,
  withOvertime,
  type OvertimeWork,
  type PayLine,
  type Payslip,
  type PayslipInput,
} from '../../lib/payroll'
import type { Profile } from '../../lib/types'
import { salaryOn } from '../../lib/compensation'
import { useAction, useAsync } from '../../lib/useAsync'
import { trackedStaff, useAttendanceData } from '../attendance/AttendanceAdmin'

const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
}
const monthEndDay = (ym: string) => addDays(`${shiftMonth(ym, 1)}-01`, -1)
const maskAccount = (a: string) => (a.length > 4 ? `•••• ${a.slice(-4)}` : a || '–')

function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ---------------------------------------------------------------------------
// Owner: monthly payroll
// ---------------------------------------------------------------------------
export function PayrollPage() {
  const [month, setMonth] = useState(klDay().slice(0, 7))
  const period = `${month}-01`
  const prevPeriod = `${shiftMonth(month, -1)}-01`
  const profiles = useAsync(() => api.listProfiles(), [])
  const slips = useAsync(() => api.listPayslips({ period }), [period])
  const prev = useAsync(() => api.listPayslips({ period: prevPeriod }), [prevPeriod])
  const details = useAsync(() => api.listStaffDetails(), [])
  const otReq = useAsync(() => api.listOvertime({ status: 'approved' }), [])
  const attTo = monthEndDay(month) > klDay() ? klDay() : monthEndDay(month)
  const att = useAttendanceData(period, attTo < period ? period : attTo)
  const salaryRecs = useAsync(() => api.listAllSalaryChanges(), [])
  const [edit, setEdit] = useState<{ value: PayslipInput; name: string; att: AttCount; salary: { amount: number; from: string } | null } | null>(null)
  const [view, setView] = useState<Payslip | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [confirmPaid, setConfirmPaid] = useState(false)
  const act = useAction()
  const changeMonth = (m: string) => {
    setMonth(m)
    setSelected([])
    setConfirmPaid(false)
  }

  const all = profiles.data ?? []
  const list = slips.data ?? []
  const ids = new Set([...trackedStaff(all).map((p) => p.id), ...list.map((s) => s.user_id)])
  const people = all.filter((p) => ids.has(p.id)).sort((a, b) => a.full_name.localeCompare(b.full_name))
  const sums = summarise(att.rows ?? [])
  const att_closed = att.closed
  const approvedOt = (otReq.data ?? []).filter((r) => r.work_date.slice(0, 7) === month)
  const otHours = (id: string) => {
    const w = overtimeFromRequests(approvedOt, id, att_closed)
    return Math.round(((w.normal_min + [...w.rest_day_min, ...w.holiday_min].reduce((a, m) => a + m, 0)) / 60) * 10) / 10
  }
  const unpaidLeave = (id: string) => (att.rows ?? []).filter((r) => r.user_id === id && r.status === 'on_leave' && !!r.leave && isUnpaidLeave(r.leave.leave_type)).length
  const drafts = list.filter((s) => s.status === 'draft')
  const paid = list.filter((s) => s.status === 'paid')
  const chosen = drafts.filter((s) => selected.includes(s.id))
  const toPay = chosen.length ? chosen : drafts
  const total = (k: 'net' | 'gross') => list.reduce((a, s) => a + s[k], 0)
  const employer = list.reduce((a, s) => a + s.epf_employer + s.socso_employer + s.eis_employer, 0)
  const name = (id: string) => all.find((p) => p.id === id)?.full_name ?? '?'
  const reload = () => {
    void slips.reload()
    setSelected([])
    setConfirmPaid(false)
  }

  const openEditor = (p: Profile) => {
    const ex = list.find((s) => s.user_id === p.id)
    const last = (prev.data ?? []).find((s) => s.user_id === p.id)
    const att: AttCount = { absent: sums.find((x) => x.user_id === p.id)?.absent ?? 0, unpaid: unpaidLeave(p.id), partial: false, ot: overtimeFromRequests(approvedOt, p.id, att_closed) }
    let value = ex ? { ...ex, allowances: ex.allowances.map((l) => ({ ...l })), deductions: ex.deductions.map((l) => ({ ...l })) } : last ? copyPayslip(last, period) : emptyPayslip(p.id, period)
    // Salary record (Staff > Salary and bonus): the salary in force on the last day of the month. A NEW payslip starts from it;
    // a saved draft is left alone and only shows a hint. Always a suggestion: the Owner types or confirms the final amount.
    const rec = salaryOn((salaryRecs.data ?? []).filter((c) => c.user_id === p.id), monthEndDay(month))
    if (rec && !ex) value = { ...value, basic: rec.new_amount }
    // New payslip: add the suggestion. Saved draft: refresh it only if the suggestion is still there (the Owner may have removed it).
    const follow = !ex || ex.deductions.some((l) => l.auto === 'attendance')
    if (follow) value = withAttendanceDeduction(value, att.absent, att.unpaid)
    setEdit({ name: p.full_name, value, att: { ...att, follow }, salary: rec ? { amount: rec.new_amount, from: rec.effective_date } : null })
  }

  const transfers = bankFileRows(toPay, (details.data ?? []).map((d) => ({ ...d, full_name: name(d.user_id) })))

  return (
    <div className="space-y-4">
      <PageHeader
        title="Payroll"
        subtitle="Owner only · you type every amount (KWSP, PERKESO, EIS and PCB from your accountant or the official calculators) · staff see their payslip only after you mark it paid"
        action={<Input className="w-auto" type="month" value={month} onChange={(e) => changeMonth(e.target.value || month)} />}
      />
      <ErrorBox error={profiles.error ?? slips.error ?? details.error ?? act.error} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['Net pay to transfer', total('net')],
          ['Gross pay', total('gross')],
          ['Employer KWSP + PERKESO + EIS', employer],
          ['Total staff cost', total('gross') + employer],
        ].map(([l, v]) => (
          <div key={l as string} className="rounded-2xl bg-card p-4 shadow-sm">
            <div className="text-xs text-foreground/50">{l}</div>
            <div className="text-lg font-semibold">{formatRM(v as number)}</div>
          </div>
        ))}
      </div>

      <Card><CardHeader><CardTitle>{`${periodLabel(period)} · ${list.length} payslip(s), ${paid.length} paid`}</CardTitle></CardHeader><CardContent>
        {!profiles.data || !slips.data ? (
          <Loading />
        ) : people.length === 0 ? (
          <Empty><EmptyDescription>No staff yet.</EmptyDescription></Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="text-left text-xs text-foreground/50">
                  <th className="py-2 pr-2" />
                  <th className="py-2 pr-2">Staff</th>
                  <th className="py-2 pr-2" title="From attendance, for reference only">Attendance</th>
                  <th className="py-2 pr-2 text-right">Gross</th>
                  <th className="py-2 pr-2 text-right">Deductions</th>
                  <th className="py-2 pr-2 text-right">Net</th>
                  <th className="py-2 pr-2">Status</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {people.map((p) => {
                  const s = list.find((x) => x.user_id === p.id)
                  const a = sums.find((x) => x.user_id === p.id)
                  const ul = unpaidLeave(p.id)
                  return (
                    <tr key={p.id} className="border-t border-foreground/5">
                      <td className="py-2 pr-2">
                        {s?.status === 'draft' && (
                          <input type="checkbox" aria-label={`Select ${p.full_name}`} checked={selected.includes(s.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, s.id] : selected.filter((x) => x !== s.id))} />
                        )}
                      </td>
                      <td className="py-2 pr-2 font-medium">{p.full_name}</td>
                      <td className="py-2 pr-2 text-xs text-foreground/60">
                        {a ? `${a.present} present · ${a.absent} absent${ul ? ` · ${ul} unpaid/emergency leave` : ''}${otHours(p.id) ? ` · OT ${otHours(p.id)} h` : ''}` : '–'}
                      </td>
                      <td className="py-2 pr-2 text-right">{s ? formatRM(s.gross) : '–'}</td>
                      <td className="py-2 pr-2 text-right">{s ? formatRM(s.total_deductions) : '–'}</td>
                      <td className="py-2 pr-2 text-right font-semibold">{s ? formatRM(s.net) : '–'}</td>
                      <td className="py-2 pr-2">
                        {!s ? <Badge variant="zinc">Not started</Badge> : s.status === 'paid' ? <Badge variant="green">Paid {formatDate(s.paid_at)}</Badge> : <Badge variant="yellow">Draft</Badge>}
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">
                        {s?.status !== 'paid' && <Button variant="outline" onClick={() => openEditor(p)}>{s ? 'Edit' : 'Start'}</Button>}
                        {s && <Button variant="ghost" onClick={() => setView(s)}>View</Button>}
                        {s?.status === 'paid' && <Button variant="ghost" busy={act.busy} onClick={() => void act.run(() => api.reopenPayslip(s.id)).then(reload)}>Reopen</Button>}
                        {s?.status === 'draft' && <Button variant="ghost" busy={act.busy} onClick={() => void act.run(() => api.deletePayslip(s.id)).then(reload)}>Delete</Button>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-foreground/50">“Start” copies last month's figures when there are any. Attendance is shown for reference only; nothing is deducted automatically.</p>
      </CardContent></Card>

      <Card><CardHeader><CardTitle>{`Pay: transfer one by one (${toPay.length})`}</CardTitle></CardHeader><CardContent>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground/70">
          <li>For each person below, make a normal transfer in PBe (Public Bank). Use the copy buttons for the account number and amount.</li>
          <li>After each transfer, press <b>Done, paid</b>. Staff can then see and download their payslip. The HUB never sends money.</li>
        </ol>
        {transfers.rows.length === 0 && transfers.missing.length === 0 ? (
          <div className="mt-3"><Empty><EmptyDescription>Nothing to pay. Save a draft payslip first.</EmptyDescription></Empty></div>
        ) : (
          <ul className="mt-3 divide-y divide-foreground/5">
            {transfers.rows.map((r) => (
              <li key={r.slip_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="font-medium">{r.name}</div>
                  <div className="text-xs text-foreground/60">
                    {r.bank_name} · {r.transfer === 'same_bank' ? 'Public Bank to Public Bank' : 'other bank (IBG / DuitNow)'} · reference “{r.reference}”
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <CopyChip label="Account" value={r.account_no} />
                  <CopyChip label="Amount" value={r.amount.toFixed(2)} />
                  <Button variant="dark" busy={act.busy} onClick={() => void act.run(() => api.markPayslipsPaid([r.slip_id])).then(reload)}>Done, paid</Button>
                </div>
              </li>
            ))}
            {transfers.missing.map((n) => (
              <li key={n} className="py-3 text-sm">
                <span className="font-medium">{n}</span> <span className="text-yellow-800">· no bank details. Add IC, bank and account number on the Staff page (Employment), or pay another way and mark paid below.</span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-foreground/5 pt-3">
          {!confirmPaid ? (
            <Button variant="outline" disabled={!toPay.length} onClick={() => setConfirmPaid(true)}>Mark {chosen.length ? `${chosen.length} selected` : `all ${toPay.length}`} as paid</Button>
          ) : (
            <>
              <Button busy={act.busy} onClick={() => void act.run(() => api.markPayslipsPaid(toPay.map((s) => s.id))).then(reload)}>
                Yes, I have paid {toPay.length} ({formatRM(toPay.reduce((a, s) => a + s.net, 0))})
              </Button>
              <Button variant="ghost" onClick={() => setConfirmPaid(false)}>Cancel</Button>
            </>
          )}
          <Button variant="ghost" disabled={!transfers.rows.length} onClick={() => downloadText(`salary-${month}-transfer-list.csv`, bankFileCsv(transfers.rows))}>Download list (CSV)</Button>
        </div>
        <p className="mt-3 text-xs text-foreground/50">To include salaries in Finance, add the total staff cost as an expense (“Salaries paid”).</p>
      </CardContent></Card>

      {edit && <PayslipEditor name={edit.name} value={edit.value} att={edit.att} salary={edit.salary} onClose={() => setEdit(null)} onDone={reload} />}
      {view && <PayslipModal slip={view} profile={all.find((p) => p.id === view.user_id)} details={(details.data ?? []).find((d) => d.user_id === view.user_id) ?? null} onClose={() => setView(null)} />}
    </div>
  )
}

interface AttCount {
  absent: number
  unpaid: number
  /** The month is not over yet: counted up to today. */
  partial: boolean
  /** Keep the suggestion in step with the basic salary (until the Owner edits or removes it). */
  follow?: boolean
  ot: OvertimeWork
}

function CopyChip({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setDone(true)
      setTimeout(() => setDone(false), 1500)
    } catch {
      /* clipboard blocked: the value is still shown to copy by hand */
    }
  }
  return (
    <button type="button" onClick={() => void copy()} className="rounded-lg border border-foreground/10 px-2 py-1 text-left text-xs hover:bg-foreground/5" title={`Copy ${label.toLowerCase()}`}>
      <span className="text-foreground/50">{label} </span>
      <span className="font-mono font-semibold">{value}</span>
      <span className="ml-1 inline-flex items-center gap-1 align-middle text-foreground/50">{done ? <><CheckIcon className="size-3.5" />copied</> : <CopyIcon className="size-3.5" />}</span>
    </button>
  )
}

function Money({ value, onChange, label }: { value: number; onChange: (n: number) => void; label?: string }) {
  const [text, setText] = useState(value ? String(value) : '')
  return (
    <Input
      aria-label={label}
      inputMode="decimal"
      placeholder="0.00"
      value={text}
      onChange={(e) => {
        const t = e.target.value.replace(/[^\d.]/g, '')
        setText(t)
        onChange(t === '' ? 0 : Math.round(Number(t) * 100) / 100 || 0)
      }}
    />
  )
}

function Lines({ title, lines, onChange, placeholder }: { title: string; lines: PayLine[]; onChange: (l: PayLine[]) => void; placeholder: string }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs font-semibold text-foreground/50">
        <span>{title}</span>
        <Button variant="link" size="inline" type="button" onClick={() => onChange([...lines, { label: '', amount: 0 }])}>+ Add</Button>
      </div>
      {lines.length === 0 && <p className="text-xs text-foreground/40">None</p>}
      {lines.map((l, i) => (
        <div key={`${i}-${l.auto ?? ''}-${l.auto ? l.amount : ''}`} className="mb-2 flex gap-2">
          <Input className="flex-1" placeholder={placeholder} value={l.label} onChange={(e) => onChange(lines.map((x, j) => (j === i ? { label: e.target.value, amount: x.amount } : x)))} />
          <div className="w-28"><Money label={`${title} amount`} value={l.amount} onChange={(n) => onChange(lines.map((x, j) => (j === i ? { label: x.label, amount: n } : x)))} /></div>
          <button type="button" className="px-1 text-foreground/40" aria-label="Remove" onClick={() => onChange(lines.filter((_, j) => j !== i))}><XIcon className="size-4" /></button>
        </div>
      ))}
    </div>
  )
}

function PayslipEditor({ name, value, att, salary, onClose, onDone }: { name: string; value: PayslipInput; att: AttCount; salary: { amount: number; from: string } | null; onClose: () => void; onDone: () => void }) {
  const [p, setP] = useState(value)
  const act = useAction()
  const [follow, setFollow] = useState(!!att.follow)
  const hasAuto = p.deductions.some((l) => l.auto === 'attendance')
  const otCount = (l: PayLine[]) => l.filter((x) => x.auto === 'overtime').length
  const [followOt, setFollowOt] = useState(otCount(value.allowances) > 0)
  const set = (x: Partial<PayslipInput>) => {
    let n = { ...p, ...x }
    if (x.deductions && hasAuto && !x.deductions.some((l) => l.auto === 'attendance')) setFollow(false) // edited or removed by the Owner
    if (x.allowances && otCount(x.allowances) < otCount(p.allowances)) setFollowOt(false)
    // Keep the HUB's suggestions in step with the basic salary while they are still suggestions.
    if ('basic' in x && follow) n = withAttendanceDeduction(n, att.absent, att.unpaid)
    if ('basic' in x && followOt) n = withOvertime(n, att.ot)
    setP(n)
  }
  const otTotalMin = att.ot.normal_min + [...att.ot.rest_day_min, ...att.ot.holiday_min].reduce((a, m) => a + m, 0)
  const suggest = () => {
    setFollow(true)
    setP(withAttendanceDeduction(p, att.absent, att.unpaid))
  }
  const t = computePay(p)
  const problem = checkPayslip(p)
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}><DialogContent><DialogHeader><DialogTitle>{`${name} · ${periodLabel(p.period)}`}</DialogTitle></DialogHeader>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Basic salary (RM)"><Money value={p.basic} onChange={(n) => set({ basic: n })} /></Field>
          <Field label="Overtime pay (RM)"><Money value={p.overtime} onChange={(n) => set({ overtime: n })} /></Field>
        </div>
        {salary && (
          <p className="-mt-2 text-xs text-foreground/60">
            Salary record: RM {salary.amount.toFixed(2)} (from {salary.from}).{' '}
            {p.basic === salary.amount ? 'The basic salary above matches it.' : <Button variant="link" size="inline" type="button" onClick={() => set({ basic: salary.amount })}>Use it as the basic salary</Button>}
            {' '}It is only a reference; confirm the amount before you save.
          </p>
        )}
        <Lines title="Allowances" placeholder="e.g. Transport" lines={p.allowances} onChange={(l) => set({ allowances: l })} />
        {otTotalMin > 0 && (
          <div className="rounded-xl border border-foreground/10 p-3 text-xs text-foreground/70">
            <div>
              Overtime you approved: <b>{(att.ot.normal_min / 60).toFixed(2)} h</b> on working days
              {att.ot.rest_day_min.length ? <>, <b>{att.ot.rest_day_min.length}</b> Friday(s) worked</> : null}
              {att.ot.holiday_min.length ? <>, <b>{att.ot.holiday_min.length}</b> public holiday(s) worked</> : null}.
            </div>
            <div className="mt-1">
              Hourly rate = basic ÷ {DAILY_RATE_DIVISOR} ÷ {NORMAL_HOURS}. Working day 1.5×; Friday ½ day (up to 4 h) or 1 day, 2× after 8 h; public holiday 2 days, 3× after 8 h.{' '}
              <Button variant="link" size="inline" type="button" onClick={() => { setFollowOt(true); setP(withOvertime(p, att.ot)) }}>
                {otCount(p.allowances) ? 'Recalculate overtime' : 'Add overtime suggestion'}
              </Button>
            </div>
          </div>
        )}
        <div>
          <div className="mb-1 text-xs font-semibold text-foreground/50">Statutory (from your accountant or the official tables)</div>
          <div className="grid grid-cols-[1fr_7rem_7rem] items-center gap-2 text-sm">
            <span />
            <span className="text-xs text-foreground/50">Employee</span>
            <span className="text-xs text-foreground/50">Employer</span>
            {STATUTORY_FIELDS.map((f) => (
              <div key={f.key} className="contents">
                <span>{f.label}</span>
                <Money label={`${f.label}`} value={p[f.key]} onChange={(n) => set({ [f.key]: n })} />
                <Money label={`${f.label} employer`} value={p[f.employer]} onChange={(n) => set({ [f.employer]: n })} />
              </div>
            ))}
            <span>PCB (income tax)</span>
            <Money label="PCB" value={p.pcb} onChange={(n) => set({ pcb: n })} />
            <span />
          </div>
        </div>
        <div className="rounded-xl border border-foreground/10 p-3 text-xs text-foreground/70">
          <div>
            Attendance {periodLabel(p.period)}{att.partial ? ' (up to today)' : ''}: <b>{att.absent}</b> absent, <b>{att.unpaid}</b> unpaid or emergency leave.
            {' '}Annual leave, medical leave and lateness are not deducted.
          </div>
          {att.absent + att.unpaid > 0 ? (
            <div className="mt-1">
              {hasAuto
                ? `Suggested deduction added below (basic ÷ ${DAILY_RATE_DIVISOR} per day). Change or remove it if needed.`
                : follow
                  ? `A deduction (basic ÷ ${DAILY_RATE_DIVISOR} per day) will be suggested once the basic salary is entered.`
                  : 'Suggestion not used.'}{' '}
              {!(follow && !hasAuto) && (
                <Button variant="link" size="inline" type="button" onClick={suggest}>
                  {hasAuto ? 'Recalculate' : 'Add suggestion'}
                </Button>
              )}
            </div>
          ) : null}
          {att.partial && <div className="mt-1 text-yellow-800">The month is not over yet. Recalculate before paying.</div>}
        </div>
        <Lines title="Other deductions" placeholder="e.g. Salary advance" lines={p.deductions} onChange={(l) => set({ deductions: l })} />
        <Field label="Note on payslip (optional)"><Textarea rows={2} value={p.note} onChange={(e) => set({ note: e.target.value })} /></Field>
        <div className="rounded-xl bg-foreground/5 p-3 text-sm">
          <div className="flex justify-between"><span>Gross pay</span><span>{formatRM(t.gross)}</span></div>
          <div className="flex justify-between"><span>Total deductions</span><span>− {formatRM(t.total_deductions)}</span></div>
          <div className="mt-1 flex justify-between text-base font-semibold"><span>Net pay</span><span>{formatRM(t.net)}</span></div>
        </div>
        {problem && <p className="text-sm text-red-700">{problem}</p>}
        <ErrorBox error={act.error} />
        <div className="flex gap-2">
          <Button variant="dark" busy={act.busy} disabled={!!problem} onClick={() => void act.run(() => api.savePayslip(p)).then((ok) => ok && (onDone(), onClose()))}>Save draft</Button>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </DialogContent></Dialog>
  )
}

// ---------------------------------------------------------------------------
// Payslip document (screen and PDF)
// ---------------------------------------------------------------------------
interface SlipPerson {
  name: string
  job: string
  ic: string
  bank: string
}

function slipLines(s: Payslip) {
  const earnings: PayLine[] = [{ label: 'Basic salary', amount: s.basic }, ...s.allowances, ...(s.overtime ? [{ label: 'Overtime', amount: s.overtime }] : [])]
  const deductions: PayLine[] = [
    ...(s.epf_employee ? [{ label: 'KWSP (EPF)', amount: s.epf_employee }] : []),
    ...(s.socso_employee ? [{ label: 'PERKESO (SOCSO)', amount: s.socso_employee }] : []),
    ...(s.eis_employee ? [{ label: 'EIS (SIP)', amount: s.eis_employee }] : []),
    ...(s.pcb ? [{ label: 'PCB (income tax)', amount: s.pcb }] : []),
    ...s.deductions,
  ]
  const employer: PayLine[] = [
    { label: 'KWSP (EPF)', amount: s.epf_employer },
    { label: 'PERKESO (SOCSO)', amount: s.socso_employer },
    { label: 'EIS (SIP)', amount: s.eis_employer },
  ].filter((l) => l.amount)
  return { earnings, deductions, employer }
}

const person = (profile: Profile | undefined, d: StaffDetails | null, fallbackName: string): SlipPerson => ({
  name: profile?.full_name ?? fallbackName,
  job: [profile?.job_title, profile?.department].filter(Boolean).join(' · '),
  ic: d?.ic_no ?? '',
  bank: d?.bank_name ? `${d.bank_name} ${maskAccount(d.bank_account_no)}` : '',
})

function PayslipModal({ slip, profile, details, onClose }: { slip: Payslip; profile: Profile | undefined; details: StaffDetails | null; onClose: () => void }) {
  const who = person(profile, details, '')
  const { earnings, deductions, employer } = slipLines(slip)
  const act = useAction()
  const Row = ({ l }: { l: PayLine }) => (
    <div className="flex justify-between py-0.5"><span>{l.label}</span><span>{formatRM(l.amount)}</span></div>
  )
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}><DialogContent><DialogHeader><DialogTitle>{`Payslip · ${periodLabel(slip.period)}`}</DialogTitle></DialogHeader>
      <div className="space-y-3 text-sm">
        {slip.status === 'draft' && <Badge variant="yellow">Draft: staff cannot see this yet</Badge>}
        <div>
          <div className="font-semibold">{who.name}</div>
          <div className="text-xs text-foreground/60">{[who.job, who.ic && `IC ${who.ic}`, who.bank].filter(Boolean).join(' · ')}</div>
        </div>
        <div>
          <div className="text-xs font-semibold text-foreground/50">Earnings</div>
          {earnings.map((l, i) => <Row key={i} l={l} />)}
          <div className="flex justify-between border-t border-foreground/10 pt-1 font-medium"><span>Gross pay</span><span>{formatRM(slip.gross)}</span></div>
        </div>
        <div>
          <div className="text-xs font-semibold text-foreground/50">Deductions</div>
          {deductions.length ? deductions.map((l, i) => <Row key={i} l={l} />) : <p className="text-foreground/40">None</p>}
          <div className="flex justify-between border-t border-foreground/10 pt-1 font-medium"><span>Total deductions</span><span>{formatRM(slip.total_deductions)}</span></div>
        </div>
        <div className="flex justify-between rounded-xl bg-ink p-3 text-base font-semibold text-white"><span>Net pay</span><span className="text-brand">{formatRM(slip.net)}</span></div>
        {employer.length > 0 && (
          <div className="text-xs text-foreground/60">
            <div className="font-semibold text-foreground/50">Paid by the company on top of your salary</div>
            {employer.map((l, i) => <Row key={i} l={l} />)}
          </div>
        )}
        {slip.note && <p className="text-xs text-foreground/60">{slip.note}</p>}
        {slip.paid_at && <p className="text-xs text-foreground/50">Paid {formatDate(slip.paid_at)}</p>}
        <ErrorBox error={act.error} />
        <Button variant="dark" busy={act.busy} onClick={() => void act.run(() => downloadPayslipPdf(slip, who))}>Download PDF</Button>
      </div>
    </DialogContent></Dialog>
  )
}

/** Builds the payslip PDF on the phone (no server). jsPDF is loaded only when needed. */
async function downloadPayslipPdf(s: Payslip, who: SlipPerson) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const L = 20
  const R = 190
  const rm = (n: number) => `RM ${n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  let y = 22
  doc.setFont('helvetica', 'bold').setFontSize(16).text('WAN ADVERTISING', L, y)
  doc.setFont('helvetica', 'normal').setFontSize(10).text('Print & Signs', L, (y += 5))
  doc.setFont('helvetica', 'bold').setFontSize(13).text(`PAYSLIP  ${periodLabel(s.period).toUpperCase()}`, R, 22, { align: 'right' })
  if (s.status === 'draft') doc.setTextColor(200, 0, 0).setFontSize(10).text('DRAFT (not paid)', R, 27, { align: 'right' }).setTextColor(0, 0, 0)
  doc.setDrawColor(0).setLineWidth(0.4).line(L, (y += 4), R, y)
  y += 7
  doc.setFont('helvetica', 'bold').setFontSize(11).text(who.name, L, y)
  doc.setFont('helvetica', 'normal').setFontSize(9)
  for (const t of [who.job, who.ic && `IC: ${who.ic}`, who.bank && `Paid to: ${who.bank}`, s.paid_at && `Payment date: ${formatDate(s.paid_at)}`].filter(Boolean) as string[]) doc.text(t, L, (y += 5))
  const { earnings, deductions, employer } = slipLines(s)
  const section = (title: string, lines: PayLine[], totalLabel?: string, total?: number) => {
    y += 9
    doc.setFont('helvetica', 'bold').setFontSize(10).text(title, L, y)
    doc.setFont('helvetica', 'normal').setFontSize(10)
    if (!lines.length) doc.text('None', L, (y += 6))
    for (const l of lines) {
      y += 6
      doc.text(l.label, L, y)
      doc.text(rm(l.amount), R, y, { align: 'right' })
    }
    if (totalLabel != null && total != null) {
      doc.setLineWidth(0.2).line(L, (y += 3), R, y)
      doc.setFont('helvetica', 'bold').text(totalLabel, L, (y += 5)).text(rm(total), R, y, { align: 'right' })
    }
  }
  section('EARNINGS', earnings, 'Gross pay', s.gross)
  section('DEDUCTIONS', deductions, 'Total deductions', s.total_deductions)
  y += 10
  doc.setFillColor(20, 20, 20).rect(L, y - 6, R - L, 10, 'F')
  doc.setTextColor(255, 255, 255).setFont('helvetica', 'bold').setFontSize(12).text('NET PAY', L + 3, y + 0.5).text(rm(s.net), R - 3, y + 0.5, { align: 'right' })
  doc.setTextColor(0, 0, 0)
  y += 4
  if (employer.length) section('EMPLOYER CONTRIBUTIONS (paid by the company, not deducted)', employer)
  if (s.note) {
    doc.setFont('helvetica', 'normal').setFontSize(9)
    doc.text(doc.splitTextToSize(`Note: ${s.note}`, R - L) as string[], L, (y += 10))
  }
  doc.setFont('helvetica', 'italic').setFontSize(8).setTextColor(110).text('This is a computer-generated payslip from WAN ADVERTISING HUB. No signature is required.', L, 285)
  doc.save(`payslip-${s.period.slice(0, 7)}-${who.name.replace(/[^\w]+/g, '-').toLowerCase()}.pdf`)
}

// ---------------------------------------------------------------------------
// Everyone: my payslips
// ---------------------------------------------------------------------------
export function MyPayslips() {
  const { profile } = useMe()
  const slips = useAsync(() => api.listPayslips({ userId: profile.id }), [profile.id])
  const details = useAsync(() => api.getStaffDetails(profile.id), [profile.id])
  const [view, setView] = useState<Payslip | null>(null)
  return (
    <div className="space-y-4">
      <PageHeader title="My payslips" subtitle="Only you and the Owner can see these. A payslip shows here after the salary is paid." />
      <ErrorBox error={slips.error} />
      <Card><CardContent>
        {!slips.data ? (
          <Loading />
        ) : slips.data.length === 0 ? (
          <Empty><EmptyDescription>No payslips yet.</EmptyDescription></Empty>
        ) : (
          <ul className="divide-y divide-foreground/5">
            {slips.data.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <div className="font-medium">{periodLabel(s.period)}</div>
                  <div className="text-xs text-foreground/50">Paid {formatDate(s.paid_at)} · net {formatRM(s.net)}</div>
                </div>
                <Button variant="outline" onClick={() => setView(s)}>View / PDF</Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent></Card>
      {view && <PayslipModal slip={view} profile={profile} details={details.data ?? null} onClose={() => setView(null)} />}
    </div>
  )
}

