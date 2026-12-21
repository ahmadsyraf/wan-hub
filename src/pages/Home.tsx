import { Link } from 'react-router-dom'
import { useMe } from '../auth/AuthContext'
import { InstallPrompt } from '../components/InstallPrompt'
import { OrderRow } from '../components/OrderRow'
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Loading, PageHeader } from '@/components/app'
import { api } from '../data/api'
import { formatDate } from '../lib/format'
import { BUILT_PHASE, visibleNav } from '../lib/nav'
import { can } from '../lib/permissions'
import { useAsync } from '../lib/useAsync'
import { isOpen, isOverdue } from '../lib/workflow'
import { isLowStock } from '../lib/inventory'

// Stat cards are quiet surfaces: the figure carries the meaning, a small dot flags what needs attention.
const statCard = 'rounded-xl border border-border bg-card p-5 transition-colors hover:bg-muted'
const statFigure = 'text-3xl font-semibold tabular-nums'
const statLabel = 'mt-1 flex items-center gap-2 text-sm text-foreground/60'

export default function Home() {
  const me = useMe()
  const hasOrders = can(me.permissions, 'orders', 'limited')
  const { data: mine, loading } = useAsync(() => (hasOrders ? api.listOrders({ mine: true }) : Promise.resolve([])), [hasOrders])
  const { data: all } = useAsync(() => (hasOrders ? api.listOrders() : Promise.resolve([])), [hasOrders])
  const hasInventory = can(me.permissions, 'inventory', 'view')
  const { data: materials } = useAsync(() => (hasInventory ? api.listMaterials() : Promise.resolve([])), [hasInventory])
  const lowStock = (materials ?? []).filter(isLowStock)
  const tiles = visibleNav(me.permissions, me.profile.role)
  const myOpen = (mine ?? []).filter((o) => isOpen(o.status))
  const overdue = (all ?? []).filter((o) => isOverdue(o))

  return (
    <div className="space-y-6">
      <PageHeader title="Today" subtitle={formatDate(new Date().toISOString())} />
      <InstallPrompt />

      {(hasOrders || hasInventory) && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {hasOrders && <>
          <Link to="/orders" className={statCard}>
            <div className={statFigure}>{myOpen.length}</div>
            <div className={statLabel}>My open jobs</div>
          </Link>
          <Link to="/orders/list/all?overdue=1" className={statCard}>
            <div className={`${statFigure} ${overdue.length ? 'text-red-600 dark:text-red-400' : ''}`}>{overdue.length}</div>
            <div className={statLabel}>{overdue.length > 0 && <span className="size-2 rounded-full bg-red-600" />}Overdue{me.permissions.orders === 'limited' ? ' (my jobs)' : ''}</div>
          </Link>
          </>}
          {hasInventory && (
            <Link to="/inventory" className={statCard}>
              <div className={statFigure}>{lowStock.length}</div>
              <div className={statLabel}>{lowStock.length > 0 && <span className="size-2 rounded-full bg-brand" />}Low-stock materials</div>
            </Link>
          )}
        </div>
      )}

      <div>
        <h2 className="mb-3 text-sm font-semibold text-foreground/60">Modules</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {tiles.map((t) => (
            <Link key={t.to} to={t.to} className={`rounded-2xl border border-foreground/5 bg-card p-4 shadow-sm hover:border-brand ${t.phase > BUILT_PHASE ? 'opacity-60' : ''}`}>
              <t.icon className="size-6 text-foreground/60" strokeWidth={1.75} />
              <div className="mt-2 font-semibold">{t.label}</div>
              <div className="text-xs text-foreground/50">{t.phase > BUILT_PHASE ? `Coming in Phase ${t.phase}` : t.description}</div>
            </Link>
          ))}
        </div>
      </div>

      {hasOrders && (
        <Card><CardHeader><CardTitle>My jobs</CardTitle><CardAction>{<Link to="/orders/list/all?mine=1" className="text-sm font-semibold underline">See all</Link>}</CardAction></CardHeader><CardContent>
          {loading ? <Loading /> : myOpen.length === 0 ? <Empty><EmptyDescription>No open jobs assigned to you.</EmptyDescription></Empty> : (
            <div className="divide-y divide-foreground/5">
              {myOpen.slice(0, 6).map((o) => <OrderRow key={o.id} o={o} />)}
            </div>
          )}
        </CardContent></Card>
      )}
    </div>
  )
}
