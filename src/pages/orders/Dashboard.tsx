import { PlusIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Link } from 'react-router-dom'
import { useMe } from '../../auth/AuthContext'
import { OrderRow } from '../../components/OrderRow'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { ErrorBox, Loading, PageHeader } from '@/components/app'
import { api } from '../../data/api'
import { can } from '../../lib/permissions'
import { useAsync } from '../../lib/useAsync'
import { isOpen, isOverdue, STATUS_LABELS, STATUSES } from '../../lib/workflow'

export default function OrdersDashboard() {
  const me = useMe()
  const { data, error, loading } = useAsync(() => api.listOrders(), [])
  const canCreate = can(me.permissions, 'orders', 'use')
  if (loading) return <Loading />
  const orders = data ?? []
  const open = orders.filter((o) => isOpen(o.status))
  const overdue = open.filter((o) => isOverdue(o))
  const soon = open
    .filter((o) => !isOverdue(o) && o.deadline && new Date(o.deadline).getTime() - Date.now() < 48 * 3600_000)
    .sort((a, b) => (a.deadline ?? '').localeCompare(b.deadline ?? ''))
  const mine = open.filter((o) => o.assignees.some((a) => a.user_id === me.profile.id))
  const counts = STATUSES.filter((s) => isOpen(s)).map((s) => ({ s, n: open.filter((o) => o.status === s).length }))

  return (
    <div className="space-y-5">
      <PageHeader
        title="Orders"
        subtitle={me.permissions.orders === 'limited' ? 'Jobs assigned to you' : `${open.length} open orders · updates live`}
        action={canCreate && <Button asChild><Link to="/orders/new"><PlusIcon />New order</Link></Button>}
      />
      <ErrorBox error={error} />
      {/* The open statuses read as one production board, in workflow order; hairlines come from the 1px gaps. */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-4 lg:grid-cols-8">
        {counts.map(({ s, n }) => (
          <Link key={s} to={`/orders/list/all?status=${s}`} className="bg-card p-4 transition-colors hover:bg-muted">
            <div className={`text-2xl font-semibold tabular-nums ${n ? '' : 'text-foreground/30'}`}>{n}</div>
            <div className="mt-1 text-xs leading-tight text-foreground/60">{STATUS_LABELS[s]}</div>
          </Link>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle className="flex items-center gap-2">{overdue.length > 0 && <span className="size-2 rounded-full bg-red-600" />}Overdue<span className="font-mono text-sm text-foreground/50 tabular-nums">{overdue.length}</span></CardTitle></CardHeader><CardContent>
          {overdue.length === 0 ? <Empty><EmptyDescription>Nothing overdue.</EmptyDescription></Empty> : <div className="divide-y divide-foreground/5">{overdue.map((o) => <OrderRow key={o.id} o={o} />)}</div>}
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="flex items-center gap-2">Due in the next 48 hours<span className="font-mono text-sm text-foreground/50 tabular-nums">{soon.length}</span></CardTitle></CardHeader><CardContent>
          {soon.length === 0 ? <Empty><EmptyDescription>Nothing due soon.</EmptyDescription></Empty> : <div className="divide-y divide-foreground/5">{soon.map((o) => <OrderRow key={o.id} o={o} />)}</div>}
        </CardContent></Card>
        <Card className="lg:col-span-2"><CardHeader><CardTitle className="flex items-center gap-2">My jobs<span className="font-mono text-sm text-foreground/50 tabular-nums">{mine.length}</span></CardTitle></CardHeader><CardContent>
          {mine.length === 0 ? <Empty><EmptyDescription>No open jobs assigned to you.</EmptyDescription></Empty> : <div className="divide-y divide-foreground/5">{mine.map((o) => <OrderRow key={o.id} o={o} />)}</div>}
        </CardContent></Card>
      </div>
    </div>
  )
}
