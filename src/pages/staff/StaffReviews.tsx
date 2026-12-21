// Staff Management Stage C3: performance reviews. The Owner writes; staff see only what the Owner shares.
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox } from '@/components/app'
import { api } from '../../data/api'
import { klDay } from '../../lib/attendance'
import { formatDate } from '../../lib/format'
import type { Role } from '../../lib/permissions'
import { latestReviews, quarterOf, REVIEW_TYPES, reviewProblem, reviewRange, type ReviewType } from '../../lib/review'
import { useAction, useAsync } from '../../lib/useAsync'
import { kpiFor } from './kpiData'

export function ReviewsCard({ userId, isOwner, role }: { userId: string; isOwner: boolean; role: Role }) {
  const { data, reload, error } = useAsync(() => api.listReviews(userId), [userId])
  const [type, setType] = useState<ReviewType>('monthly')
  const [period, setPeriod] = useState(klDay().slice(0, 7))
  const [f, setF] = useState({ strengths: '', improvements: '', goals: '', comment: '', share: false })
  const [history, setHistory] = useState(false)
  const act = useAction()
  const list = isOwner && history ? (data ?? []) : latestReviews(data ?? [])
  if (!isOwner && !data?.length) return null
  const problem = reviewProblem({ period_type: type, period, ...f })
  const switchType = (t: ReviewType) => { setType(t); setPeriod(t === 'monthly' ? klDay().slice(0, 7) : quarterOf(klDay())) }
  const save = () =>
    act.run(async () => {
      const { from, to } = reviewRange(type, period)
      const kpi = await kpiFor(userId, role, from, to) // the KPI result the Owner is looking at, saved with the review
      await api.saveReview({ user_id: userId, period_type: type, period, ...f, kpi_total: kpi.total })
      setF({ strengths: '', improvements: '', goals: '', comment: '', share: false })
      await reload()
    })
  return (
    <Card><CardHeader><CardTitle>Performance reviews</CardTitle><CardAction>{isOwner && <Button variant="link" size="inline" type="button" className="text-sm" onClick={() => setHistory(!history)}>{history ? 'Show latest only' : 'Show all versions'}</Button>}</CardAction></CardHeader><CardContent>
      <ErrorBox error={error} />
      {!list.length ? <Empty><EmptyDescription>No reviews yet.</EmptyDescription></Empty> : (
        <div className="space-y-3 text-sm">
          {list.map((r) => (
            <div key={r.id} className="rounded-xl bg-foreground/[0.03] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{REVIEW_TYPES[r.period_type]} · {r.period}</span>
                <span className="flex items-center gap-2 text-xs text-foreground/60">
                  {r.kpi_total != null && <Badge variant="zinc">KPI {r.kpi_total}</Badge>}
                  {isOwner && <Badge variant={r.employee_can_view ? 'green' : 'zinc'}>{r.employee_can_view ? 'Shared with employee' : 'Owner only'}</Badge>}
                  {formatDate(r.created_at)}{r.reviewed_by_name ? ` · ${r.reviewed_by_name}` : ''}
                </span>
              </div>
              {([['Strengths', r.strengths], ['To improve', r.improvements], ['Goals', r.goals], ['Comment', r.comment]] as const).filter(([, t]) => t).map(([k, t]) => (
                <div key={k} className="mt-2"><div className="text-xs font-semibold uppercase text-foreground/50">{k}</div><div className="whitespace-pre-wrap">{t}</div></div>
              ))}
            </div>
          ))}
        </div>
      )}
      {isOwner && (
        <div className="mt-4 space-y-3 border-t border-foreground/5 pt-4">
          <h3 className="text-sm font-semibold">Write a review</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type"><NativeSelect value={type} onChange={(e) => switchType(e.target.value as ReviewType)}>{Object.entries(REVIEW_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></Field>
            <Field label={type === 'monthly' ? 'Month' : 'Quarter'} hint={type === 'quarterly' ? 'Like 2026-Q4' : undefined}>
              {type === 'monthly'
                ? <Input type="month" value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} />
                : <NativeSelect value={period} onChange={(e) => setPeriod(e.target.value)}>{[0, 1, 2, 3].map((i) => { const y = Number(klDay().slice(0, 4)); const q = `${y}-Q${i + 1}`; return <option key={q} value={q}>{q}</option> })}</NativeSelect>}
            </Field>
          </div>
          <Field label="Strengths"><Textarea value={f.strengths} onChange={(e) => setF({ ...f, strengths: e.target.value })} /></Field>
          <Field label="To improve"><Textarea value={f.improvements} onChange={(e) => setF({ ...f, improvements: e.target.value })} /></Field>
          <Field label="Goals for next period"><Textarea value={f.goals} onChange={(e) => setF({ ...f, goals: e.target.value })} /></Field>
          <Field label="Comment"><Textarea value={f.comment} onChange={(e) => setF({ ...f, comment: e.target.value })} /></Field>
          <Label className="min-h-11 gap-3 font-normal"><Switch checked={f.share} onCheckedChange={(v) => setF({ ...f, share: v })} />Share with the employee</Label>
          <div className="flex items-center gap-3">
            <Button variant="dark" busy={act.busy} disabled={!!problem} onClick={() => void save()}>Save review</Button>
            <ErrorBox error={act.error} />
          </div>
          <p className="text-xs text-foreground/50">A saved review is never edited or deleted: saving again adds a new version, and the newest one counts. The KPI result at the time of writing is saved with it. Reviews do not change salary, bonus or promotion by themselves.</p>
        </div>
      )}
    </CardContent></Card>
  )
}
