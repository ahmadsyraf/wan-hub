import { Link } from 'react-router-dom'
import { useMe } from '../../auth/AuthContext'
import { OrderRow } from '../../components/OrderRow'
import { Card, Empty, ErrorBox, PageHeader, Spinner } from '../../components/ui'
import { api } from '../../data/api'
import { can } from '../../lib/permissions'
import { useAsync } from '../../lib/useAsync'
import { isOpen, isOverdue, STATUS_LABELS, STATUSES } from '../../lib/workflow'

export default function OrdersDashboard() {
  const me = useMe()
  const { data, error, loading } = useAsync(() => api.listOrders(), [])
  const canCreate = can(me.permissions, 'orders', 'use')
  if (loading) return <Spinner />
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
        action={canCreate && <Link to="/orders/new" className="inline-flex min-h-11 items-center rounded-xl bg-brand px-4 py-2 text-sm font-semibold">+ New Order</Link>}
      />
      <ErrorBox error={error} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        {counts.map(({ s, n }) => (
          <Link key={s} to={`/orders/list/all?status=${s}`} className="rounded-2xl bg-white p-3 shadow-sm hover:ring-2 hover:ring-brand">
            <div className="text-2xl font-bold">{n}</div>
            <div className="text-xs leading-tight text-black/60">{STATUS_LABELS[s]}</div>
          </Link>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<span className="text-red-600">Overdue ({overdue.length})</span>}>
          {overdue.length === 0 ? <Empty>Nothing overdue.</Empty> : <div className="divide-y divide-black/5">{overdue.map((o) => <OrderRow key={o.id} o={o} />)}</div>}
        </Card>
        <Card title={`Due in next 48 hours (${soon.length})`}>
          {soon.length === 0 ? <Empty>Nothing due soon.</Empty> : <div className="divide-y divide-black/5">{soon.map((o) => <OrderRow key={o.id} o={o} />)}</div>}
        </Card>
        <Card title={`My jobs (${mine.length})`} className="lg:col-span-2">
          {mine.length === 0 ? <Empty>No open jobs assigned to you.</Empty> : <div className="divide-y divide-black/5">{mine.map((o) => <OrderRow key={o.id} o={o} />)}</div>}
        </Card>
      </div>
    </div>
  )
}
