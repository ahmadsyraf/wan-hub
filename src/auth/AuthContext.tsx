import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, type SessionUser } from '../data/api'

interface AuthState {
  user: SessionUser | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  refresh: () => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      setUser(await api.getSession())
    } catch {
      setUser(null)
    }
  }, [])

  useEffect(() => {
    refresh().finally(() => setLoading(false))
    // Re-check permissions whenever data changes (e.g. Owner changed my access or deactivated me).
    return api.subscribe(() => void refresh())
  }, [refresh])

  const value: AuthState = {
    user,
    loading,
    refresh,
    signIn: async (email, password) => setUser(await api.signIn(email, password)),
    signOut: async () => {
      await api.signOut()
      setUser(null)
    },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useAuth outside AuthProvider')
  return c
}

/** The signed-in user; only call inside protected routes. */
export function useMe(): SessionUser {
  const { user } = useAuth()
  if (!user) throw new Error('Not signed in')
  return user
}
