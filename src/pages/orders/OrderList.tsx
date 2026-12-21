import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useParams, useSearchParams } from 'react-router-dom'
import { useMe } from '../../auth/AuthContext'
import { OrderRow } from '../../components/OrderRow'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { ErrorBox, Loading, PageHeader } from '@/components/app'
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
      <Card><CardContent>
        <Input
          type="search"
          placeholder={me.permissions.orders === 'limited' ? 'Search order no. or customer name' : 'Search order no., customer name or phone'}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="mt-2 flex flex-wrap gap-x-6">
          <Label className="min-h-11 gap-3 font-normal"><Switch checked={mine} onCheckedChange={(v) => setFlag('mine', v)} />Only my jobs</Label>
          <Label className="min-h-11 gap-3 font-normal"><Switch checked={overdueOnly} onCheckedChange={(v) => setFlag('overdue', v)} />Only overdue</Label>
          {statusParam && (
            <Button variant="link" size="inline" className="text-sm" onClick={() => { const p = new URLSearchParams(params); p.delete('status'); setParams(p) }}>
              Clear status filter
            </Button>
          )}
        </div>
      </CardContent></Card>
      <ErrorBox error={error} />
      <Card><CardContent>
        {loading ? <Loading /> : rows.length === 0 ? <Empty><EmptyDescription>No orders found.</EmptyDescription></Empty> : <div className="divide-y divide-foreground/5">{rows.map((o) => <OrderRow key={o.id} o={o} />)}</div>}
      </CardContent></Card>
    </div>
  )
}
