import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../data/api'

/** Load data, reload on demand and whenever orders change (realtime). */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], live = true) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const fnRef = useRef(fn)
  useEffect(() => {
    fnRef.current = fn
  })

  const reload = useCallback(async () => {
    try {
      const d = await fnRef.current()
      setData(d)
      setError(null)
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    setLoading(true)
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  useEffect(() => (live ? api.subscribe(() => void reload()) : undefined), [live, reload])

  return { data, error, loading, reload, setData }
}

/** Run an action with busy + error state. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const run = useCallback(async (f: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await f()
      return true
    } catch (e) {
      setError(e)
      return false
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, error, run, setError }
}
