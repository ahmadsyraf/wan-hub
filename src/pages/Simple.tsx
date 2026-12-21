import { useState } from 'react'
import { PhotoEditor } from '../components/Avatar'
import { isIdLogin, loginLabel } from '../lib/loginId'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth, useMe } from '../auth/AuthContext'
import { InstallPrompt } from '../components/InstallPrompt'
import { Button, Card, ErrorBox, Field, Input, PageHeader } from '../components/ui'
import { api } from '../data/api'
import { NAV } from '../lib/nav'
import { ROLE_LABELS } from '../lib/permissions'
import { useAction } from '../lib/useAsync'
import { StaffHr } from './staff/StaffHr'

export function CalculatorPage() {
  // Phase 1: intentionally empty. A developer will insert the existing calculator here
  // (including Business Card) without changing any formula or rate.
  return (
    <div>
      <PageHeader title="Price Calculator" subtitle="Banner · Sticker · Board · Signboard" />
      <Card>
        <div className="py-10 text-center">
          <div className="text-5xl">🧮</div>
          <h2 className="mt-3 text-lg font-semibold">Calculator coming soon</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-black/60">
            The existing WAN ADVERTISING calculator will be moved here by the developer, with all current pricing rules unchanged. Until then, use the current calculator.
          </p>
          <a href="https://calculator.wanadvertising.com" target="_blank" rel="noreferrer" className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-brand px-4 py-2 text-sm font-semibold">
            Open current calculator ↗
          </a>
        </div>
      </Card>
    </div>
  )
}

export function ComingSoon({ path }: { path: string }) {
  const n = NAV.find((x) => x.to === path)
  return (
    <div>
      <PageHeader title={n?.label ?? 'Coming soon'} />
      <Card>
        <div className="py-10 text-center">
          <div className="text-5xl">{n?.icon ?? '🚧'}</div>
          <h2 className="mt-3 text-lg font-semibold">Coming in Phase {n?.phase ?? '?'}</h2>
          <p className="mt-1 text-sm text-black/60">{n?.description}</p>
        </div>
      </Card>
    </div>
  )
}

export function NoAccess() {
  return (
    <Card>
      <div className="py-10 text-center">
        <div className="text-5xl">🔒</div>
        <h2 className="mt-3 text-lg font-semibold">No access</h2>
        <p className="mt-1 text-sm text-black/60">You don’t have permission to open this page. Ask the Owner if you need access.</p>
        <Link to="/" className="mt-4 inline-block text-sm font-semibold underline">
          Back to Home
        </Link>
      </div>
    </Card>
  )
}

export function NotFound() {
  return (
    <Card>
      <div className="py-10 text-center">
        <h2 className="text-lg font-semibold">Page not found</h2>
        <Link to="/" className="mt-4 inline-block text-sm font-semibold underline">
          Back to Home
        </Link>
      </div>
    </Card>
  )
}

export function ProfilePage() {
  const me = useMe()
  const { signOut } = useAuth()
  const nav = useNavigate()
  const [pw, setPw] = useState('')
  const [done, setDone] = useState(false)
  const { busy, error, run } = useAction()
  const p = me.profile
  return (
    <div className="space-y-4">
      <PageHeader title="My Profile" />
      <InstallPrompt />
      <Card title="Photo">
        <PhotoEditor userId={p.id} name={p.full_name} />
      </Card>
      <Card>
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          {[
            ['Name', p.full_name],
            [isIdLogin(p.email) ? 'Login ID' : 'Email', loginLabel(p.email)],
            ['Phone', p.phone || '–'],
            ['Access role', ROLE_LABELS[p.role]],
            ['Department', p.department || '–'],
            ['Job title', p.job_title || '–'],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs font-semibold uppercase text-black/50">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
      {p.role !== 'owner' && <StaffHr userId={p.id} isOwner={false} role={p.role} />}
      {p.role === 'owner' && (
        <Card title="Settings">
          <div className="flex flex-wrap gap-2">
            <Link className="rounded-xl bg-black/5 px-3 py-2 text-sm font-semibold" to="/settings/users">Users</Link>
            <Link className="rounded-xl bg-black/5 px-3 py-2 text-sm font-semibold" to="/settings/permissions">Permissions</Link>
            <Link className="rounded-xl bg-black/5 px-3 py-2 text-sm font-semibold" to="/settings/displays">Displays</Link>
            <Link className="rounded-xl bg-black/5 px-3 py-2 text-sm font-semibold" to="/settings/schedule">Schedule</Link>
            <Link className="rounded-xl bg-black/5 px-3 py-2 text-sm font-semibold" to="/settings/audit">Audit log</Link>
          </div>
        </Card>
      )}
      <Card title="Change password">
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault()
            void run(() => api.changePassword(pw)).then((ok) => {
              if (ok) {
                setPw('')
                setDone(true)
              }
            })
          }}
        >
          <div className="flex-1">
            <Field label="New password" hint="At least 8 characters">
              <Input type="password" autoComplete="new-password" value={pw} onChange={(e) => { setPw(e.target.value); setDone(false) }} />
            </Field>
          </div>
          <Button busy={busy} disabled={pw.length < 8}>Save</Button>
        </form>
        <div className="mt-2"><ErrorBox error={error} /></div>
        {done && <p className="mt-2 text-sm text-green-700">Password changed.</p>}
      </Card>
      <Button
        variant="outline"
        className="w-full sm:w-auto"
        onClick={async () => {
          await signOut()
          nav('/login')
        }}
      >
        Sign out
      </Button>
    </div>
  )
}
