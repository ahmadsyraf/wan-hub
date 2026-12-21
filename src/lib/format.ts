export const TZ = 'Asia/Kuala_Lumpur'

const rm = new Intl.NumberFormat('en-MY', { style: 'currency', currency: 'MYR', minimumFractionDigits: 2 })
export const formatRM = (n: number | null | undefined) => (n == null ? '–' : rm.format(n).replace('MYR', 'RM'))

export const formatDateTime = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('en-MY', {
        timeZone: TZ,
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '–'

export const formatDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-MY', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' }) : '–'

/** "2026-12-20T14:30" in KL time, for <input type="datetime-local">. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(new Date(iso).getTime() + 8 * 3600_000) // Malaysia has no DST: fixed UTC+8
  return d.toISOString().slice(0, 16)
}

/** Interpret a datetime-local value as KL time and return ISO (UTC). */
export function fromLocalInput(v: string): string | null {
  if (!v) return null
  return new Date(`${v}:00+08:00`).toISOString()
}

export function durationText(ms: number): string {
  const h = Math.floor(ms / 3600_000)
  if (h < 1) return `${Math.max(1, Math.round(ms / 60_000))} min`
  if (h < 48) return `${h} h`
  return `${Math.floor(h / 24)} days`
}
