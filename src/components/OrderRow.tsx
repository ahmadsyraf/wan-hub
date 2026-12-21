import { Link } from 'react-router-dom'
import { formatDateTime } from '../lib/format'
import type { OrderSummary } from '../lib/types'
import { isOverdue } from '../lib/workflow'
import { Pill, StatusBadge } from './ui'

export function OrderRow({ o }: { o: OrderSummary }) {
  const overdue = isOverdue(o)
  return (
    <Link to={`/orders/${o.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 py-3 hover:bg-black/[0.02]">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-black/50">{o.order_no}</span>
          {o.priority === 'urgent' && <Pill tone="yellow">Urgent</Pill>}
          {overdue && <Pill tone="red">Overdue</Pill>}
        </div>
        <div className="truncate font-semibold">{o.title}</div>
        <div className="truncate text-xs text-black/60">{o.customer_name}</div>
      </div>
      <div className="flex flex-col items-end gap-1 text-right">
        <StatusBadge status={o.status} />
        <span className={`text-xs ${overdue ? 'font-semibold text-red-600' : 'text-black/50'}`}>Due {formatDateTime(o.deadline)}</span>
      </div>
    </Link>
  )
}
