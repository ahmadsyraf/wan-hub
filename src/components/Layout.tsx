import { useEffect, useState } from 'react'
import { Avatar, refreshPhotos } from './Avatar'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth, useMe } from '../auth/AuthContext'
import { api } from '../data/api'
import type { DemoApi } from '../data/demo'
import { BUILT_PHASE, visibleNav } from '../lib/nav'
import { ROLE_LABELS } from '../lib/permissions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Logo } from '@/components/app'
import { MoonIcon, SunIcon } from 'lucide-react'
import { useTheme } from '../lib/theme'

/** Light/dark switch for the dark sidebar and phone header. */
function ThemeButton({ label }: { label?: boolean }) {
  const { dark, toggle } = useTheme()
  const text = dark ? 'Light mode' : 'Dark mode'
  return (
    <button type="button" onClick={toggle} aria-label={text} title={text} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm text-white/70 hover:bg-white/10">
      {dark ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}
      {label && text}
    </button>
  )
}

export function DemoBanner() {
  const [ask, setAsk] = useState(false)
  if (api.mode !== 'demo') return null
  return (
    <div className="sticky top-0 z-50 flex h-7 items-center justify-center bg-red-600 px-3 text-center text-xs font-semibold text-white">
      DEMO PREVIEW · MOCK DATA ONLY · not connected to a real database ·{' '}
      <button className="underline" onClick={() => setAsk(true)}>
        Reset demo data
      </button>
      <Dialog open={ask} onOpenChange={(o) => { if (!o) setAsk(false) }}><DialogContent><DialogHeader><DialogTitle>Reset demo data?</DialogTitle></DialogHeader>
        <div className="space-y-4 text-left text-sm font-normal text-foreground">
          <p>All changes made in this demo go back to the starting mock data, and you are signed out.</p>
          <div className="flex gap-2">
            <Button variant="destructive" onClick={() => { ;(api as DemoApi).resetDemo(); window.location.reload() }}>Reset</Button>
            <Button variant="ghost" onClick={() => setAsk(false)}>Cancel</Button>
          </div>
        </div>
      </DialogContent></Dialog>
    </div>
  )
}

export function Layout() {
  const user = useMe()
  const profile = user.profile
  const { signOut } = useAuth()
  const nav = useNavigate()
  // Photos are per signed-in user: reload them when the user changes.
  useEffect(() => {
    void refreshPhotos()
  }, [profile.id])
  // Desktop sidebar can be folded to icons only; the choice is remembered on this device.
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('wan.sidebar') === 'collapsed')
  const toggle = () => setCollapsed((c) => { localStorage.setItem('wan.sidebar', c ? 'open' : 'collapsed'); return !c })
  const banner = api.mode === 'demo' ? '1.75rem' : '0px'
  const items = visibleNav(user.permissions, profile.role)
  const phase1 = items.filter((i) => i.phase <= BUILT_PHASE)
  const later = items.filter((i) => i.phase > BUILT_PHASE)

  const linkCls = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${isActive ? 'bg-brand text-ink' : 'text-white/80 hover:bg-white/10'}`

  // Bottom bar on phones: up to 4 items.
  const bottom = [{ to: '/', label: 'Home', icon: '🏠' }, ...phase1.filter((i) => !i.ownerOnly).slice(0, 2), { to: '/profile', label: 'Me', icon: '👤' }]

  return (
    <div className="flex min-h-screen flex-col">
      <DemoBanner />
      <div className="flex flex-1">
        {/* The demo banner (1.75rem) stays pinned on top, so the sidebar sits below it and fits the rest of the screen: nothing is cut off. */}
        <aside className={`sticky hidden shrink-0 flex-col bg-ink p-4 transition-[width] md:flex ${collapsed ? 'w-20' : 'w-64'}`} style={{ top: banner, height: `calc(100vh - ${banner})` }}>
          <div className={`flex items-center ${collapsed ? 'flex-col gap-3' : 'justify-between'}`}>
            {collapsed ? <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand text-lg font-bold text-ink">W</div> : <Logo light />}
            <button
              type="button"
              onClick={toggle}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!collapsed}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/70 hover:bg-white/10"
            >
              {collapsed ? '»' : '«'}
            </button>
          </div>
          <nav className="mt-6 flex flex-1 flex-col gap-1 overflow-y-auto">
            <NavLink to="/" end className={linkCls} title="Home">
              <span>🏠</span>
              {!collapsed && 'Home'}
            </NavLink>
            {phase1.map((i) => (
              <NavLink key={i.to} to={i.to} className={linkCls} title={i.label}>
                <span>{i.icon}</span>
                {!collapsed && i.label}
              </NavLink>
            ))}
            {later.length > 0 && !collapsed && <div className="mt-4 px-3 text-[11px] font-semibold uppercase tracking-wider text-white/40">Coming later</div>}
            {later.map((i) => (
              <NavLink key={i.to} to={i.to} className={linkCls} title={i.label}>
                <span className="opacity-60">{i.icon}</span>
                {!collapsed && <span className="opacity-60">{i.label}</span>}
              </NavLink>
            ))}
          </nav>
          <NavLink to="/profile" title={profile.full_name} className={`mt-4 flex items-center gap-3 rounded-xl bg-white/5 p-3 text-white hover:bg-white/10 ${collapsed ? 'justify-center' : ''}`}>
            <Avatar userId={profile.id} name={profile.full_name} />
            {!collapsed && (
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{profile.full_name}</div>
                <div className="truncate text-xs text-white/60">
                  {ROLE_LABELS[profile.role]} · {profile.job_title}
                </div>
              </div>
            )}
          </NavLink>
          <ThemeButton label={!collapsed} />
          <button
            aria-label="Sign out"
            title="Sign out"
            className={`mt-2 rounded-xl px-3 py-2 text-sm text-white/70 hover:bg-white/10 ${collapsed ? 'text-center' : 'text-left'}`}
            onClick={async () => {
              await signOut()
              nav('/login')
            }}
          >
            {collapsed ? '⎋' : 'Sign out'}
          </button>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky z-30 flex items-center justify-between bg-ink px-4 py-3 md:hidden" style={{ top: banner }}>
            <Logo light />
            <div className="flex items-center gap-1">
              <ThemeButton />
              <NavLink to="/profile" aria-label="My profile">
                <Avatar userId={profile.id} name={profile.full_name} />
              </NavLink>
            </div>
          </header>
          <main className="mx-auto w-full max-w-6xl flex-1 p-4 pb-28 md:p-8 md:pb-8">
            <Outlet />
          </main>
        </div>
      </div>

      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 grid border-t border-foreground/10 bg-card md:hidden" style={{ gridTemplateColumns: `repeat(${bottom.length}, minmax(0, 1fr))` }}>
        {bottom.map((b) => (
          <NavLink
            key={b.to}
            to={b.to}
            end={b.to === '/'}
            className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${isActive ? 'text-foreground' : 'text-foreground/50'}`}
          >
            {({ isActive }) => (
              <>
                <span className={`flex h-7 w-12 items-center justify-center rounded-full text-base ${isActive ? 'bg-brand' : ''}`}>{b.icon}</span>
                {b.label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

