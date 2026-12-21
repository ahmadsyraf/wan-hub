import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../data/api'
import type { DisplayFeed, DisplayName } from '../../lib/types'

export type Conn = 'connecting' | 'live' | 'reconnecting' | 'offline'
export type Fatal = 'DISPLAY_REVOKED' | 'DISPLAY_DISABLED' | 'DISPLAY_NOT_AUTHORISED' | null

const tokenKey = (d: DisplayName) => `wanhub-display-token-${d}`
export const readToken = (d: DisplayName) => {
  try {
    return localStorage.getItem(tokenKey(d))
  } catch {
    return null
  }
}
export const saveToken = (d: DisplayName, t: string | null) => {
  try {
    if (t) localStorage.setItem(tokenKey(d), t)
    else localStorage.removeItem(tokenKey(d))
  } catch {
    /* storage blocked: the TV will need pairing again after reload */
  }
}

const BACKOFF = [2, 5, 10, 30]
const POLL_MS = 30_000

/**
 * Live display data: realtime signal first, 30 s version polling as fallback,
 * automatic reconnect with back-off, last good data kept while offline.
 */
export function useDisplayFeed(display: DisplayName, opts: { preview: boolean; token: string | null; onTokenInvalid: () => void }) {
  const { preview, token } = opts
  const [feed, setFeed] = useState<DisplayFeed | null>(null)
  const [conn, setConn] = useState<Conn>('connecting')
  const [lastSync, setLastSync] = useState<Date | null>(null)
  const [fatal, setFatal] = useState<Fatal>(null)
  const failures = useRef(0)
  const version = useRef<number | null>(null)
  const retryTimer = useRef<number | undefined>(undefined)
  const onInvalid = useRef(opts.onTokenInvalid)
  useEffect(() => {
    onInvalid.current = opts.onTokenInvalid
  })

  const fail = useCallback((e: unknown, retry: () => void) => {
    const msg = e instanceof Error ? e.message : String(e)
    const code = (['DISPLAY_REVOKED', 'DISPLAY_DISABLED', 'DISPLAY_NOT_AUTHORISED'] as const).find((c) => msg.includes(c))
    if (code) {
      setFatal(code)
      if (code !== 'DISPLAY_DISABLED') onInvalid.current()
      return
    }
    failures.current += 1
    setConn(failures.current >= 3 || navigator.onLine === false ? 'offline' : 'reconnecting')
    window.clearTimeout(retryTimer.current)
    retryTimer.current = window.setTimeout(retry, BACKOFF[Math.min(failures.current - 1, BACKOFF.length - 1)] * 1000)
  }, [])

  const load = useCallback(async (): Promise<void> => {
    if (!preview && !token) return
    try {
      const f = preview ? await api.getDisplayFeedPreview(display) : await api.getDisplayFeed(token!)
      version.current = f.version
      failures.current = 0
      setFeed(f)
      setFatal(null)
      setLastSync(new Date())
      setConn('live')
    } catch (e) {
      fail(e, () => void load())
    }
  }, [display, preview, token, fail])

  // Cheap poll: only fetch the full feed when the version changed.
  const poll = useCallback(async () => {
    if (!preview && !token) return
    try {
      if (preview) return void (await load())
      const v = await api.displayFeedVersion(token!)
      if (v !== version.current || failures.current > 0 || fatal) await load()
      else {
        setLastSync(new Date())
        setConn('live')
      }
    } catch (e) {
      fail(e, () => void load())
    }
  }, [preview, token, load, fail, fatal])

  useEffect(() => {
    void load()
    let debounce: number | undefined
    const signal = () => {
      window.clearTimeout(debounce)
      debounce = window.setTimeout(() => void load(), 300)
    }
    const unsub = preview ? api.subscribe(signal) : api.subscribeDisplay(signal)
    const iv = window.setInterval(() => void poll(), POLL_MS)
    const online = () => void load()
    const offline = () => setConn('offline')
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    return () => {
      unsub()
      window.clearInterval(iv)
      window.clearTimeout(debounce)
      window.clearTimeout(retryTimer.current)
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
    }
  }, [load, poll, preview])

  return { feed, conn, lastSync, fatal }
}

/** Ticks once a second; also reloads the page once at 3 am Malaysia time for all-day running. */
export function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const started = Date.now()
    const iv = window.setInterval(() => {
      const n = new Date()
      setNow(n)
      const kl = new Date(n.getTime() + 8 * 3600_000)
      if (kl.getUTCHours() === 3 && kl.getUTCMinutes() === 0 && Date.now() - started > 3600_000) window.location.reload()
    }, 1000)
    return () => window.clearInterval(iv)
  }, [])
  return now
}

/** Keep the screen awake where the browser allows it. */
export function useWakeLock() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }
    const req = () => {
      if (document.visibilityState === 'visible' && nav.wakeLock) nav.wakeLock.request('screen').then((l) => (lock = l)).catch(() => {})
    }
    req()
    document.addEventListener('visibilitychange', req)
    return () => {
      document.removeEventListener('visibilitychange', req)
      void lock?.release().catch(() => {})
    }
  }, [])
}
