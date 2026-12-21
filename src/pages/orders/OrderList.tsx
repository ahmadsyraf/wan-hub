import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useMe } from '../../auth/AuthContext'
import { OrderRow } from '../../components/OrderRow'
import { Card, Empty, ErrorBox, Input, PageHeader, Spinner, Toggle } from '../../components/ui'
import { api } from '../../data/api'
import { useAsync } from '../../lib/useAsync'
import { isOverdue, QUEUES, STATUS_LABELS, STATUSES, type OrderStatus } from '../../lib/workflow'

export default function OrderList() {
  const me = useMe()
  const { queue = 'all' } = useParams()
  const [params, setParams] = useSearchParams()
  const q = QUEUES[queue] ?? QUEUES.all
  const statusParam = params.get('status') as OrderStatus | null
  const statuses = statusParam && STATUSES.includes(statusParam) ? [statusParam] : q.statuses
  const mine = params.get('mine') === '1'
  const overdueOnly = params.get('overdue') === '1'
  const [text, setText] = useState(params.get('q') ?? '')
  const [search, setSearch] = useState(text)

  useEffect(() => {
    const t = setTimeout(() => setSearch(text), 250)
    return () => clearTimeout(t)
  }, [text])

  const { data, error, loading } = useAsync(() => api.listOrders({ q: search, statuses, mine }), [search, statuses.join(','), mine])
  const rows = (data ?? []).filter((o) => !overdueOnly || isOverdue(o))

  const setFlag = (k: string, v: boolean) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, '1')
    else p.delete(k)
    setParams(p, { replace: true })
  }

  return (
    <div className="space-y-4">
      <PageHeader title={statusParam ? STATUS_LABELS[statusParam] : q.label} subtitle={`${rows.length} orders`} />
      <Card>
        <Input
          type="search"
          placeholder={me.permissions.orders === 'limited' ? 'Search order no. or customer name' : 'Search order no., customer name or phone'}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="mt-2 flex flex-wrap gap-x-6">
          <Toggle label="Only my jobs" checked={mine} onChange={(v) => setFlag('mine', v)} />
          <Toggle label="Only overdue" checked={overdueOnly} onChange={(v) => setFlag('overdue', v)} />
          {statusParam && (
            <button className="text-sm underline" onClick={() => { const p = new URLSearchParams(params); p.delete('status'); setParams(p) }}>
              Clear status filter
            </button>
          )}
        </div>
      </Card>
      <ErrorBox error={error} />
      <Card>
        {loading ? <Spinner /> : rows.length === 0 ? <Empty>No orders found.</Empty> : <div className="divide-y divide-black/5">{rows.map((o) => <OrderRow key={o.id} o={o} />)}</div>}
      </Card>
    </div>
  )
}
