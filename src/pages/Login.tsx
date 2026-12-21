import { useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { DemoBanner } from '../components/Layout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, ErrorBox, Logo } from '@/components/app'
import { api } from '../data/api'
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '../data/seed'
import { ROLE_LABELS } from '../lib/permissions'
import { useAction } from '../lib/useAsync'

export default function Login() {
  const { user, signIn } = useAuth()
  const nav = useNavigate()
  const loc = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAction()
  const from = (loc.state as { from?: string } | null)?.from ?? '/'

  if (user) return <Navigate to={from} replace />

  const go = (e: string, p: string) => run(async () => {
    await signIn(e, p)
    nav(from, { replace: true })
  })

  return (
    <div className="flex min-h-screen flex-col bg-ink">
      <DemoBanner />
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex justify-center">
            <Logo light />
          </div>
          <form
            className="space-y-4 rounded-2xl bg-card p-6 shadow-xl"
            onSubmit={(e) => {
              e.preventDefault()
              void go(email, password)
            }}
          >
            <h1 className="text-lg font-semibold">Sign in to HUB</h1>
            <Field label="ID or email">
              <Input type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Password">
              <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <ErrorBox error={error} />
            <Button className="w-full" busy={busy} type="submit">
              Sign in
            </Button>
            <p className="text-center text-xs text-foreground/50">No account? Ask the Owner to create one for you.</p>
          </form>

          {api.mode === 'demo' && (
            <div className="mt-4 rounded-2xl bg-white/10 p-4 text-white">
              <div className="mb-2 text-sm font-semibold">Demo accounts (mock)</div>
              <p className="mb-3 text-xs text-white/70">Tap a role to sign in and see what that person sees. Password for all: {DEMO_PASSWORD}</p>
              <div className="grid grid-cols-2 gap-2">
                {DEMO_ACCOUNTS.map((a) => (
                  <button key={a.id} disabled={busy} onClick={() => void go(a.email, DEMO_PASSWORD)} className="rounded-xl bg-white/10 px-3 py-2 text-left text-xs hover:bg-brand hover:text-ink">
                    <div className="font-semibold">{ROLE_LABELS[a.role]}</div>
                    <div className="opacity-70">{a.full_name}</div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
