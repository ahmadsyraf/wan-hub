// Profile photo with a fallback initial. Photos are loaded once and shared by every Avatar on the page.
import { useEffect, useState } from 'react'
import { api } from '../data/api'

let photos: Record<string, string> = {}
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

/** Load (or reload after a change) every photo this user may see. */
export function refreshPhotos() {
  loading = api
    .listProfilePhotos()
    .then((p) => {
      photos = p
    })
    .catch(() => {
      photos = {}
    })
    .finally(() => listeners.forEach((l) => l()))
  return loading
}

function usePhotos() {
  const [, tick] = useState(0)
  useEffect(() => {
    const l = () => tick((n) => n + 1)
    listeners.add(l)
    if (!loading) void refreshPhotos()
    return () => {
      listeners.delete(l)
    }
  }, [])
  return photos
}

const SIZES = { sm: 'h-9 w-9 text-sm', md: 'h-12 w-12 text-base', lg: 'h-24 w-24 text-3xl' } as const

export function Avatar({ userId, name, size = 'sm', className = '' }: { userId: string; name: string; size?: keyof typeof SIZES; className?: string }) {
  const src = usePhotos()[userId]
  return src ? (
    <img src={src} alt={name} className={`${SIZES[size]} shrink-0 rounded-full object-cover ${className}`} />
  ) : (
    <span aria-hidden className={`${SIZES[size]} flex shrink-0 items-center justify-center rounded-full bg-brand font-semibold text-ink ${className}`}>
      {name.trim().slice(0, 1).toUpperCase() || '?'}
    </span>
  )
}

/** Shrink a chosen picture to a square JPEG (centre crop) small enough to store. */
export async function photoToDataUrl(file: File, size = 256): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose a picture (JPG or PNG)')
  if (file.size > 20 * 1024 * 1024) throw new Error('Picture is too big (over 20 MB)')
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => {
      const i = new Image()
      i.onload = () => ok(i)
      i.onerror = () => bad(new Error('This picture cannot be opened. Try a JPG or PNG.'))
      i.src = url
    })
    const s = Math.min(img.naturalWidth, img.naturalHeight)
    const c = document.createElement('canvas')
    c.width = c.height = size
    c.getContext('2d')!.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size)
    return c.toDataURL('image/jpeg', 0.85)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Photo with Change / Remove buttons (own profile, or any staff page for the Owner). */
export function PhotoEditor({ userId, name }: { userId: string; name: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const has = !!usePhotos()[userId]
  const run = async (f: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await f()
      await refreshPhotos()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar userId={userId} name={name} size="lg" />
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <label className={`inline-flex min-h-11 cursor-pointer items-center rounded-xl bg-ink px-4 text-sm font-semibold text-white dark:bg-foreground dark:text-background ${busy ? 'opacity-50' : 'hover:bg-black'}`}>
            {busy ? 'Saving…' : has ? 'Change photo' : 'Add photo'}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void run(async () => api.setProfilePhoto(userId, await photoToDataUrl(f)))
              }}
            />
          </label>
          {has && (
            <button type="button" disabled={busy} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-foreground/60 hover:bg-foreground/5" onClick={() => void run(() => api.setProfilePhoto(userId, null))}>
              Remove
            </button>
          )}
        </div>
        <p className="text-xs text-foreground/50">Take a photo or choose one. It is cropped to a square and made small.</p>
        {error && <p className="text-sm text-red-700">{error}</p>}
      </div>
    </div>
  )
}
