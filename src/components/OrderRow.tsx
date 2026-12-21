import { Link } from 'react-router-dom'
import { formatDateTime } from '../lib/format'
import type { OrderSummary } from '../lib/types'
import { isOverdue } from '../lib/workflow'
import { Badge } from '@/components/ui/badge'
import { StatusBadge } from '@/components/app'

export function OrderRow({ o }: { o: OrderSummary }) {
  const overdue = isOverdue(o)
  return (
    <Link to={`/orders/${o.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 py-3 hover:bg-foreground/[0.02]">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-foreground/50">{o.order_no}</span>
          {o.priority === 'urgent' && <Badge variant="yellow">Urgent</Badge>}
          {overdue && <Badge variant="red">Overdue</Badge>}
        </div>
        <div className="truncate font-semibold">{o.title}</div>
        <div className="truncate text-xs text-foreground/60">{o.customer_name}</div>
      </div>
      <div className="flex flex-col items-end gap-1 text-right">
        <StatusBadge status={o.status} />
        <span className={`text-xs ${overdue ? 'font-semibold text-red-600' : 'text-foreground/50'}`}>Due {formatDateTime(o.deadline)}</span>
      </div>
    </Link>
  )
}
