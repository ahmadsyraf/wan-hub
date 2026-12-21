import { NavLink, Outlet } from 'react-router-dom'
import { useMe } from '../../auth/AuthContext'
import { can } from '../../lib/permissions'
import { QUEUES } from '../../lib/workflow'

export default function OrdersLayout() {
  const me = useMe()
  const tabs: { to: string; label: string }[] = [
    { to: '/orders', label: 'Dashboard' },
    ...Object.entries(QUEUES).map(([k, q]) => ({ to: `/orders/list/${k}`, label: q.label })),
  ]
  if (can(me.permissions, 'orders', 'use')) tabs.push({ to: '/orders/customers', label: 'Customers' })

  return (
    <div>
      <div className="-mx-4 mb-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end
            className={({ isActive }) => `whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-medium ${isActive ? 'bg-ink text-white dark:bg-foreground dark:text-background' : 'bg-card text-foreground/70 hover:bg-foreground/5'}`}
          >
            {t.label}
          </NavLink>
        ))}
      </div>
      <Outlet />
    </div>
  )
}
