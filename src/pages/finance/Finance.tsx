// Phase 4: Finance (Owner only). Every call here is refused by the database for anyone else.
import { DatePicker } from '../../components/DatePicker'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox, Loading, PageHeader } from '@/components/app'
import { api } from '../../data/api'
import { formatDate, formatRM } from '../../lib/format'
import { EXPENSE_CATEGORIES, expenseLabel, monthEnd, type Expense, type ExpenseInput, type OrderCost } from '../../lib/finance'
import { STATUS_LABELS, type OrderStatus } from '../../lib/workflow'
import { useAction, useAsync } from '../../lib/useAsync'
import type { OrderDetail } from '../../lib/types'

const klToday = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}
const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-MY', { timeZone: 'UTC', month: 'short', year: 'numeric' })

export default function FinancePage() {
  const thisMonth = klToday().slice(0, 7)
  const [fromM, setFromM] = useState(shiftMonth(thisMonth, -5))
  const [toM, setToM] = useState(thisMonth)
  const from = `${fromM}-01`
  const to = monthEnd(toM)
  const summary = useAsync(() => api.getFinanceSummary(from, to), [from, to])
  const jobs = useAsync(() => api.getJobProfitability(from, to), [from, to])
  const outstanding = useAsync(() => api.getOutstanding(), [])
  const expenses = useAsync(() => api.listExpenses(from, to), [from, to])
  const [edit, setEdit] = useState<ExpenseInput | null>(null)
  const del = useAction()

  const months = summary.data ?? []
  const tot = months.reduce((a, m) => ({ revenue: a.revenue + m.revenue, gross: a.gross + m.gross_profit, exp: a.exp + m.expenses, net: a.net + m.net_profit }), { revenue: 0, gross: 0, exp: 0, net: 0 })
  const owed = (outstanding.data ?? []).reduce((a, o) => a + o.balance, 0)
  const max = Math.max(1, ...months.map((m) => Math.max(m.revenue, m.expenses + m.material_cost + m.other_job_cost)))
  const reloadAll = () => {
    void summary.reload()
    void expenses.reload()
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Finance"
        subtitle="Owner only · revenue counts in the month an order is Completed · job cost = materials used (at cost on the day) + other job costs"
        action={
          <div className="flex items-end gap-2">
            <Field label="From"><Input className="w-auto" type="month" value={fromM} max={toM} onChange={(e) => setFromM(e.target.value || fromM)} /></Field>
            <Field label="To"><Input className="w-auto" type="month" value={toM} min={fromM} onChange={(e) => setToM(e.target.value || toM)} /></Field>
          </div>
        }
      />
      <ErrorBox error={summary.error ?? jobs.error ?? expenses.error ?? outstanding.error} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          ['Revenue', tot.revenue, 'bg-ink text-white dark:bg-foreground dark:text-background', 'text-brand'],
          ['Gross profit (jobs)', tot.gross, 'bg-card', ''],
          ['Expenses', tot.exp, 'bg-card', ''],
          ['Net profit', tot.net, tot.net < 0 ? 'bg-red-600 text-white' : 'bg-brand', ''],
          ['Still to collect (all open)', owed, 'bg-card', ''],
        ].map(([k, v, cls, num]) => (
          <div key={k as string} className={`rounded-2xl p-4 ${cls}`}>
            <div className={`text-xl font-bold ${num}`}>{formatRM(v as number)}</div>
            <div className="text-sm opacity-80">{k}</div>
          </div>
        ))}
      </div>

      <Card><CardHeader><CardTitle>By month</CardTitle></CardHeader><CardContent>
        {!summary.data ? <Loading /> : (
          <div className="space-y-3">
            {months.map((m) => (
              <div key={m.month} className="grid grid-cols-[5.5rem_1fr] items-center gap-3 text-sm sm:grid-cols-[6rem_1fr_16rem]">
                <div className="font-semibold">{monthLabel(m.month)}</div>
                <div className="space-y-1">
                  <div className="h-3 rounded-full bg-foreground" style={{ width: `${(m.revenue / max) * 100}%` }} title={`Revenue ${formatRM(m.revenue)}`} />
                  <div className="flex h-3 overflow-hidden rounded-full" style={{ width: `${((m.material_cost + m.other_job_cost + m.expenses) / max) * 100}%` }}>
                    <div className="bg-orange-400" style={{ flex: m.material_cost }} title={`Materials ${formatRM(m.material_cost)}`} />
                    <div className="bg-amber-300" style={{ flex: m.other_job_cost }} title={`Other job costs ${formatRM(m.other_job_cost)}`} />
                    <div className="bg-zinc-400" style={{ flex: m.expenses }} title={`Expenses ${formatRM(m.expenses)}`} />
                  </div>
                </div>
                <div className="col-span-2 text-foreground/70 sm:col-span-1 sm:text-right">
                  {formatRM(m.revenue)} in · {m.jobs} job{m.jobs === 1 ? '' : 's'} · net <span className={m.net_profit < 0 ? 'font-semibold text-red-700' : 'font-semibold'}>{formatRM(m.net_profit)}</span>
                </div>
              </div>
            ))}
            <div className="flex flex-wrap gap-4 pt-2 text-xs text-foreground/60">
              <span><span className="mr-1 inline-block h-2 w-4 rounded bg-foreground" />Revenue</span>
              <span><span className="mr-1 inline-block h-2 w-4 rounded bg-orange-400" />Materials</span>
              <span><span className="mr-1 inline-block h-2 w-4 rounded bg-amber-300" />Other job costs</span>
              <span><span className="mr-1 inline-block h-2 w-4 rounded bg-zinc-400" />Expenses</span>
            </div>
          </div>
        )}
      </CardContent></Card>

      <Card><CardHeader><CardTitle>Job profitability (completed jobs)</CardTitle></CardHeader><CardContent>
        {!jobs.data ? <Loading /> : !jobs.data.length ? <Empty><EmptyDescription>No jobs completed in this period.</EmptyDescription></Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-foreground/50">
                  <th className="py-2">Job</th><th>Completed</th><th className="text-right">Revenue</th><th className="text-right">Materials</th><th className="text-right">Other</th><th className="text-right">Profit</th><th className="text-right">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/5">
                {jobs.data.slice().reverse().map((j) => (
                  <tr key={j.order_id}>
                    <td className="py-2.5">
                      <Link className="font-semibold underline" to={`/orders/${j.order_id}`}>{j.order_no}</Link> {j.title}
                      <div className="text-xs text-foreground/50">{j.customer_name}{j.amount_paid < j.revenue && ` · unpaid ${formatRM(j.revenue - j.amount_paid)}`}</div>
                      {j.uncosted_usage > 0 && <Badge variant="yellow">{j.uncosted_usage} material use(s) had no cost price</Badge>}
                    </td>
                    <td>{formatDate(j.completed_at)}</td>
                    <td className="text-right">{formatRM(j.revenue)}</td>
                    <td className="text-right">{formatRM(j.material_cost)}</td>
                    <td className="text-right">{formatRM(j.other_cost)}</td>
                    <td className={`text-right font-semibold ${j.profit < 0 ? 'text-red-700' : ''}`}>{formatRM(j.profit)}</td>
                    <td className="text-right">{j.margin_pct != null ? `${j.margin_pct}%` : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-foreground/50">Material cost is only as complete as the usage staff record in Inventory. A job with no price entered shows RM 0 revenue.</p>
          </div>
        )}
      </CardContent></Card>

      <Card><CardHeader><CardTitle>Expenses</CardTitle><CardAction>{<Button onClick={() => setEdit({ expense_date: klToday(), category: 'other', description: '', amount: 0, supplier: '', note: '' })}>+ Add expense</Button>}</CardAction></CardHeader><CardContent>
        <p className="mb-2 text-xs text-foreground/50">Do not enter material purchases here: materials are counted as job cost when used, so they would be counted twice.</p>
        <ErrorBox error={del.error} />
        {!expenses.data ? <Loading /> : !expenses.data.length ? <Empty><EmptyDescription>No expenses in this period.</EmptyDescription></Empty> : (
          <div className="divide-y divide-foreground/5 text-sm">
            {expenses.data.map((e) => (
              <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <button className="min-w-0 text-left" onClick={() => setEdit({ ...e })}>
                  <div className="font-semibold">{e.description}</div>
                  <div className="text-xs text-foreground/50">{formatDate(`${e.expense_date}T00:00:00+08:00`)} · {expenseLabel(e.category)}{e.supplier && ` · ${e.supplier}`}</div>
                </button>
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{formatRM(e.amount)}</span>
                  <Button variant="ghost" className="min-h-9 px-2" onClick={() => void del.run(() => api.deleteExpense(e.id)).then(reloadAll)}>Delete</Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent></Card>

      <Card><CardHeader><CardTitle>Still to collect</CardTitle></CardHeader><CardContent>
        {!outstanding.data ? <Loading /> : !outstanding.data.length ? <Empty><EmptyDescription>Nothing outstanding.</EmptyDescription></Empty> : (
          <div className="divide-y divide-foreground/5 text-sm">
            {outstanding.data.map((o) => (
              <div key={o.order_id} className="flex flex-wrap justify-between gap-2 py-2">
                <div><Link className="font-mono underline" to={`/orders/${o.order_id}`}>{o.order_no}</Link> · {o.title} · {o.customer_name} <span className="text-xs text-foreground/50">({STATUS_LABELS[o.status as OrderStatus] ?? o.status})</span></div>
                <div><span className="font-semibold">{formatRM(o.balance)}</span> <span className="text-xs text-foreground/50">of {formatRM(o.total)}</span></div>
              </div>
            ))}
          </div>
        )}
      </CardContent></Card>

      <Card><CardHeader><CardTitle>Payroll</CardTitle></CardHeader><CardContent>
        <p className="text-sm text-foreground/70">
          Payslips and the bank payment file are on the <Link className="underline" to="/payroll">Payroll</Link> page. You type every amount there; the HUB does not calculate
          KWSP, PERKESO, EIS or PCB and never sends money. To include salaries here, add the month's total staff cost as an expense (“Salaries paid”).
        </p>
      </CardContent></Card>

      {edit && <ExpenseModal value={edit} onClose={() => setEdit(null)} onDone={reloadAll} />}
    </div>
  )
}

function ExpenseModal({ value, onClose, onDone }: { value: ExpenseInput; onClose: () => void; onDone: () => void }) {
  const [e, setE] = useState(value)
  const act = useAction()
  const set = (p: Partial<Expense>) => setE({ ...e, ...p })
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}><DialogContent><DialogHeader><DialogTitle>{e.id ? 'Edit expense' : 'Add expense'}</DialogTitle></DialogHeader>
      <form
        className="space-y-3"
        onSubmit={(ev) => {
          ev.preventDefault()
          void act.run(() => api.saveExpense(e)).then((ok) => {
            if (ok) {
              onDone()
              onClose()
            }
          })
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date"><DatePicker value={e.expense_date} onChange={(d) => set({ expense_date: d })} required /></Field>
          <Field label="Amount (RM)"><Input type="number" step="0.01" min={0.01} value={e.amount || ''} onChange={(x) => set({ amount: Number(x.target.value) })} required /></Field>
        </div>
        <Field label="Category">
          <NativeSelect value={e.category} onChange={(x) => set({ category: x.target.value as Expense['category'] })}>
            {EXPENSE_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Description"><Input value={e.description} onChange={(x) => set({ description: x.target.value })} required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Paid to (optional)"><Input value={e.supplier} onChange={(x) => set({ supplier: x.target.value })} /></Field>
          <Field label="Note"><Input value={e.note} onChange={(x) => set({ note: x.target.value })} /></Field>
        </div>
        <ErrorBox error={act.error} />
        <div className="flex gap-2">
          <Button busy={act.busy}>Save</Button>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </DialogContent></Dialog>
  )
}

/** Owner-only card on the order page: other job costs, and profit once the job is completed. */
export function JobCostCard({ o }: { o: OrderDetail }) {
  const costs = useAsync(() => api.listOrderCosts(o.id), [o.id])
  const completed = o.events.filter((e) => e.kind === 'status' && e.to_status === 'completed').map((e) => e.created_at).sort().at(-1)
  const day = completed ? new Date(new Date(completed).getTime() + 8 * 3600_000).toISOString().slice(0, 10) : null
  const profit = useAsync(() => (day ? api.getJobProfitability(day, day) : Promise.resolve([])), [day, costs.data?.length])
  const [desc, setDesc] = useState('')
  const [amount, setAmount] = useState('')
  const act = useAction()
  const row = profit.data?.find((j) => j.order_id === o.id)
  return (
    <Card><CardHeader><CardTitle>Job cost (Owner only)</CardTitle></CardHeader><CardContent>
      <div className="space-y-3 text-sm">
        {row ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[['Revenue', row.revenue], ['Materials', row.material_cost], ['Other costs', row.other_cost], ['Profit', row.profit]].map(([k, v]) => (
              <div key={k as string} className="rounded-xl bg-foreground/5 p-2"><div className="text-xs text-foreground/50">{k}</div><div className="font-semibold">{formatRM(v as number)}</div></div>
            ))}
          </div>
        ) : (
          <p className="text-foreground/60">Profit is shown here and in Finance once the job is Completed.</p>
        )}
        <div className="divide-y divide-foreground/5">
          {(costs.data ?? []).map((c: OrderCost) => (
            <div key={c.id} className="flex justify-between gap-2 py-1.5">
              <span>{c.description}</span>
              <span className="flex items-center gap-2">{formatRM(c.amount)}<Button variant="link" size="inline" className="text-xs" onClick={() => void act.run(() => api.deleteOrderCost(c.id)).then(() => costs.reload())}>remove</Button></span>
            </div>
          ))}
        </div>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void act.run(() => api.addOrderCost(o.id, desc, Number(amount))).then((ok) => {
              if (ok) {
                setDesc('')
                setAmount('')
                void costs.reload()
              }
            })
          }}
        >
          <div className="min-w-40 flex-1"><Field label="Other job cost"><Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. crane rental, subcontractor" /></Field></div>
          <div className="w-28"><Field label="RM"><Input type="number" step="0.01" min={0.01} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field></div>
          <Button variant="dark" busy={act.busy} disabled={!desc || !amount}>Add</Button>
        </form>
        <ErrorBox error={act.error ?? costs.error} />
      </div>
    </CardContent></Card>
  )
}
