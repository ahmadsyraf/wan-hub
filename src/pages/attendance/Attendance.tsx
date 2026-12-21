// Phase 3: staff attendance screen (mobile first). Location is read only when a button is pressed.
import { DatePicker } from '../../components/DatePicker'
import { CheckIcon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useMe } from '../../auth/AuthContext'
import { QrScanner } from '../../components/QrScanner'
import { scheduleSettings } from '../../components/ScheduleDateTime'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox, Loading, PageHeader } from '@/components/app'
import { api } from '../../data/api'
import type { DemoApi } from '../../data/demo'
import { MOCK_OFFICE } from '../../data/demo-attendance'
import {
  addDays,
  DAY_STATUS_LABELS,
  DAY_STATUS_TONE,
  dayRow,
  daysBetween,
  explainPunchError,
  hoursText,
  distanceM,
  klDay,
  klTime,
  LEAVE_TYPES,
  leaveWorkingDays,
  METHOD_LABELS,
  scheduleFor,
  trackedFrom,
  type AttendanceSettings,
  type DayRow,
  type GeoReading,
  type LeaveType,
  type PunchKind,
} from '../../lib/attendance'
import { formatDateTime } from '../../lib/format'
import { getLocationOnce } from '../../lib/geo'
import { useAction, useAsync } from '../../lib/useAsync'
import { LeaveBalance } from '../staff/StaffHr'

export const fmt12 = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}
export const fmtDayLong = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-MY', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
export const fmtDayShort = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-MY', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })

export function scheduleText(day: string, closed: string[]) {
  const s = scheduleFor(day, closed)
  if (!s) return closed.includes(day) ? 'Public holiday · office closed' : 'Off day · office closed'
  return `${fmt12(s.start)} – ${fmt12(s.end)}${s.end > '14:00' ? ' · break 1–2 pm' : ''}`
}

export function AttendanceLayout() {
  const me = useMe()
  const owner = me.profile.role === 'owner'
  const tabs = [
    { to: '/attendance', label: 'My attendance', end: true },
    { to: '/attendance/leave', label: 'Leave' },
    ...(owner
      ? [
          { to: '/attendance/team', label: 'Team today' },
          { to: '/attendance/requests', label: 'Requests' },
          { to: '/attendance/report', label: 'Monthly report' },
          { to: '/attendance/settings', label: 'Settings' },
        ]
      : []),
  ]
  return (
    <div>
      <div className="mb-4 flex gap-2 overflow-x-auto">
        {tabs.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => `whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-medium ${isActive ? 'bg-ink text-white dark:bg-foreground dark:text-background' : 'bg-card text-foreground/70'}`}>
            {t.label}
          </NavLink>
        ))}
      </div>
      <Outlet />
    </div>
  )
}

function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  return now
}

type DemoLoc = 'real' | 'inside' | 'outside' | 'poor'
function demoReading(mode: DemoLoc): GeoReading | null {
  if (mode === 'inside') return { lat: MOCK_OFFICE.lat + 0.00008, lng: MOCK_OFFICE.lng + 0.00005, accuracy: 14 }
  if (mode === 'outside') return { lat: MOCK_OFFICE.lat + 0.0027, lng: MOCK_OFFICE.lng, accuracy: 12 }
  if (mode === 'poor') return { lat: MOCK_OFFICE.lat, lng: MOCK_OFFICE.lng, accuracy: 250 }
  return null
}

type Step = 'idle' | 'locating' | 'scanning' | 'saving'

export default function MyAttendance() {
  const me = useMe()
  const now = useClock()
  const today = klDay(now)
  const from = addDays(today, -30)
  const { data: settings, error: sErr } = useAsync(() => api.getAttendanceSettings(), [])
  const { data: closed } = useAsync(() => scheduleSettings().then((s) => s.closed_dates), [], false)
  const { data: punches, reload } = useAsync(() => api.listPunches({ from, to: today, userId: me.profile.id }), [from, today])
  const { data: leaves } = useAsync(() => api.listLeave({ userId: me.profile.id, from, to: today }), [from, today])
  const { data: requests, reload: reloadReq } = useAsync(() => api.listAttendanceRequests(), [])
  const [step, setStep] = useState<Step>('idle')
  const [reading, setReading] = useState<GeoReading | null>(null)
  const [result, setResult] = useState<{ ok: boolean; text: string; distance?: number | null } | null>(null)
  const [err, setErr] = useState<ReturnType<typeof explainPunchError> | null>(null)
  const [pending, setPending] = useState<{ kind: PunchKind; geo: GeoReading | null } | null>(null)
  const [manual, setManual] = useState<{ kind: PunchKind; day: string; time: string } | null>(null)
  const [demoLoc, setDemoLoc] = useState<DemoLoc>('inside')

  const closedDates = closed ?? []
  const row = dayRow(me.profile.id, today, punches ?? [], leaves ?? [], settings ?? { late_grace_min: 10 }, closedDates, now)
  const kind: PunchKind | null = !row.in ? 'in' : !row.out ? 'out' : null
  const history = useMemo(
    () => daysBetween(from, today).reverse().map((d) => dayRow(me.profile.id, d, punches ?? [], leaves ?? [], settings ?? { late_grace_min: 10 }, closedDates, now)).filter((r) => r.status !== 'upcoming' && r.day >= trackedFrom(me.profile)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [punches, leaves, settings, closed, today],
  )

  async function submit(k: PunchKind, geo: GeoReading | null, qr: string | null) {
    setStep('saving')
    try {
      const r = await api.clockPunch(k, geo, qr)
      setResult({ ok: true, text: `${k === 'in' ? 'Clocked in' : 'Clocked out'} at ${fmt12(klTime(r.at))}. Saved on the server.`, distance: r.distance_m })
      setErr(null)
      void reload()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setErr(explainPunchError(msg))
      setResult({ ok: false, text: 'Not saved' })
    } finally {
      setStep('idle')
      setPending(null)
    }
  }

  async function press(k: PunchKind) {
    if (step !== 'idle' || !settings) return
    setErr(null)
    setResult(null)
    setReading(null)
    let geo: GeoReading | null = null
    if (settings.gps_required) {
      setStep('locating')
      try {
        geo = api.mode === 'demo' && demoLoc !== 'real' ? demoReading(demoLoc) : await getLocationOnce()
        setReading(geo)
      } catch (e) {
        setErr(explainPunchError(e instanceof Error ? e.message : String(e)))
        setStep('idle')
        return
      }
    }
    if (settings.qr_required) {
      setPending({ kind: k, geo })
      setStep('scanning')
      return
    }
    await submit(k, geo, null)
  }

  const distanceToOffice = reading && settings?.office_lat != null && settings.office_lng != null ? Math.round(distanceM(reading.lat, reading.lng, settings.office_lat, settings.office_lng)) : null

  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-2xl bg-ink text-white dark:bg-card">
        <div className="bg-brand px-4 py-2 text-ink">
          <div className="text-sm font-semibold tracking-wide">WAN ADVERTISING</div>
          <div className="text-[11px] font-semibold">EMPLOYEE ATTENDANCE</div>
        </div>
        <div className="p-4">
          <div className="text-4xl font-semibold tabular-nums">{now.toLocaleTimeString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>
          <div className="text-sm text-white/80">{fmtDayLong(today)}</div>
          <div className="mt-1 text-sm text-brand">Work schedule: {scheduleText(today, closedDates)}</div>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <span className="rounded-full bg-white/10 px-3 py-1">In: {row.in ? fmt12(klTime(row.in.at)) : '–'}</span>
            <span className="rounded-full bg-white/10 px-3 py-1">Out: {row.out ? fmt12(klTime(row.out.at)) : '–'}</span>
            {row.status !== 'upcoming' && <span className="rounded-full bg-white/10 px-3 py-1">{DAY_STATUS_LABELS[row.status]}{row.late_min ? ` · ${row.late_min} min` : ''}</span>}
          </div>
        </div>
      </section>

      <ErrorBox error={sErr} />
      {settings && (
        <Card><CardContent>
          <div className="mb-3 flex flex-wrap gap-2 text-xs">
            <Badge variant={settings.gps_required ? 'green' : 'zinc'}>{settings.gps_required ? `GPS check · within ${settings.radius_m} m` : 'GPS check off'}</Badge>
            {settings.qr_required && <Badge variant="yellow">Office QR scan required</Badge>}
          </div>

          {kind ? (
            <Button className="w-full py-5 text-lg" variant={kind === 'in' ? 'default' : 'dark'} busy={step !== 'idle'} onClick={() => void press(kind)}>
              {step === 'locating' ? 'Getting your location…' : step === 'saving' ? 'Saving…' : step === 'scanning' ? 'Scan the QR…' : kind === 'in' ? 'Clock In' : 'Clock Out'}
            </Button>
          ) : (
            <div className="rounded-xl bg-green-50 p-4 text-center text-sm font-semibold text-green-800">Done for today. Clocked in and out.</div>
          )}
          {settings.gps_required && <p className="mt-2 text-center text-xs text-foreground/50">Your location is read once when you press the button. It is not tracked.</p>}

          {api.mode === 'demo' && settings.gps_required && (
            <div className="mt-3 rounded-xl border border-dashed border-red-300 p-3">
              <Field label="Demo only: location to use" hint="The demo office is a made-up point, so a real phone GPS will be outside it.">
                <NativeSelect value={demoLoc} onChange={(e) => setDemoLoc(e.target.value as DemoLoc)}>
                  <option value="inside">Inside the office (mock)</option>
                  <option value="outside">300 m away (mock)</option>
                  <option value="poor">Poor GPS, 250 m accuracy (mock)</option>
                  <option value="real">Real phone GPS</option>
                </NativeSelect>
              </Field>
            </div>
          )}

          {(reading || result) && (
            <div className="mt-4 grid grid-cols-3 gap-2 text-center text-sm">
              <div className="rounded-xl bg-foreground/5 p-2">
                <div className="text-xs text-foreground/50">Accuracy</div>
                <div className="font-semibold">{reading ? `${Math.round(reading.accuracy)} m` : '–'}</div>
              </div>
              <div className="rounded-xl bg-foreground/5 p-2">
                <div className="text-xs text-foreground/50">Distance</div>
                <div className="font-semibold">{result?.distance != null ? `${Math.round(result.distance)} m` : distanceToOffice != null ? `${distanceToOffice} m` : '–'}</div>
              </div>
              <div className={`rounded-xl p-2 ${result?.ok ? 'bg-green-100 text-green-800' : result ? 'bg-red-100 text-red-700' : 'bg-foreground/5'}`}>
                <div className="text-xs opacity-70">Server</div>
                <div className="font-semibold">{result?.ok ? 'Verified' : result ? 'Not saved' : 'Checking…'}</div>
              </div>
            </div>
          )}
          {result?.ok && <p className="mt-3 rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-800"><CheckIcon className="mr-1 inline size-4 align-text-bottom" />{result.text}</p>}
          {err && (
            <div className="mt-3 space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <p>{err.text}</p>
              <div className="flex flex-wrap gap-2">
                {err.retry && kind && <Button onClick={() => void press(kind)}>Try again</Button>}
                {err.manual && kind && (
                  <Button variant="outline" onClick={() => setManual({ kind, day: today, time: klTime(new Date().toISOString()) })}>Send manual request</Button>
                )}
              </div>
            </div>
          )}
          <div className="mt-3 text-right">
            <Button variant="link" size="inline" className="text-sm" onClick={() => setManual({ kind: kind ?? 'in', day: today, time: '09:00' })}>Forgot to clock in or out?</Button>
          </div>
        </CardContent></Card>
      )}

      <SiteJobs settings={settings} />

      <MyRequests requests={(requests ?? []).filter((r) => r.user_id === me.profile.id)} onDone={() => void reloadReq()} />

      <Card><CardHeader><CardTitle>Attendance history (last 30 days)</CardTitle></CardHeader><CardContent>
        <HistoryTable rows={history} />
      </CardContent></Card>

      {step === 'scanning' && pending && (
        <Dialog open onOpenChange={(o) => { if (!o) { setStep('idle'); setPending(null) } }}><DialogContent><DialogHeader><DialogTitle>Scan the office QR</DialogTitle></DialogHeader>
          <QrScanner
            demoToken={api.mode === 'demo' ? ((api as DemoApi).load().attendance_settings.qr_token ?? null) : undefined}
            onCancel={() => { setStep('idle'); setPending(null) }}
            onResult={(text) => void submit(pending.kind, pending.geo, text)}
          />
        </DialogContent></Dialog>
      )}
      {manual && <ManualRequestModal initial={manual} onClose={() => setManual(null)} onDone={() => void reloadReq()} />}
    </div>
  )
}

export function HistoryTable({ rows, onCorrect }: { rows: DayRow[]; onCorrect?: (r: DayRow) => void }) {
  if (!rows.length) return <Empty><EmptyDescription>No records yet.</EmptyDescription></Empty>
  return (
    <div className="divide-y divide-foreground/5 text-sm">
      {rows.map((r) => (
        <div key={r.user_id + r.day} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div className="min-w-0">
            <div className="font-semibold">{fmtDayShort(r.day)}</div>
            <div className="text-xs text-foreground/50">
              {r.in ? `${fmt12(klTime(r.in.at))} – ${r.out ? fmt12(klTime(r.out.at)) : '…'}` : r.leave ? LEAVE_TYPES[r.leave.leave_type] : r.schedule ? '' : 'Closed'}
              {r.worked_min != null && ` · ${hoursText(r.worked_min)}`}
              {r.extra_min > 0 && ` · +${hoursText(r.extra_min)} extra`}
              {r.in && ` · ${METHOD_LABELS[r.in.method]}`}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {r.in && !r.verified && <Badge variant="yellow">Not GPS-verified</Badge>}
            <Badge variant={DAY_STATUS_TONE[r.status]}>{DAY_STATUS_LABELS[r.status]}{r.status === 'late' ? ` ${r.late_min}m` : ''}</Badge>
            {onCorrect && <Button variant="ghost" className="min-h-9 px-2" onClick={() => onCorrect(r)}>Correct</Button>}
          </div>
        </div>
      ))}
    </div>
  )
}

function ManualRequestModal({ initial, onClose, onDone }: { initial: { kind: PunchKind; day: string; time: string }; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ ...initial, reason: '' })
  const act = useAction()
  const today = klDay()
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}><DialogContent><DialogHeader><DialogTitle>Manual attendance request</DialogTitle></DialogHeader>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          void act.run(() => api.requestAttendance(v.kind, v.day, v.time, v.reason)).then((ok) => {
            if (ok) {
              onDone()
              onClose()
            }
          })
        }}
      >
        <p className="text-sm text-foreground/60">The Owner checks and approves it. Use this when GPS fails, you forgot, or you started or ended the day at a site.</p>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Type">
            <NativeSelect value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as PunchKind })}>
              <option value="in">Clock in</option>
              <option value="out">Clock out</option>
            </NativeSelect>
          </Field>
          <Field label="Date"><DatePicker allowClosed value={v.day} max={today} min={addDays(today, -31)} onChange={(d) => setV({ ...v, day: d })} required /></Field>
          <Field label="Time"><Input type="time" value={v.time} onChange={(e) => setV({ ...v, time: e.target.value })} required /></Field>
        </div>
        <Field label="Reason"><Textarea value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} placeholder="e.g. GPS kept failing at the office / started at Mock Klinik site" required /></Field>
        <ErrorBox error={act.error} />
        <div className="flex gap-2">
          <Button busy={act.busy}>Send request</Button>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </DialogContent></Dialog>
  )
}

function MyRequests({ requests, onDone }: { requests: Awaited<ReturnType<typeof api.listAttendanceRequests>>; onDone: () => void }) {
  const act = useAction()
  const recent = requests.slice(0, 5)
  if (!recent.length) return null
  return (
    <Card><CardHeader><CardTitle>My attendance requests</CardTitle></CardHeader><CardContent>
      <ErrorBox error={act.error} />
      <div className="divide-y divide-foreground/5 text-sm">
        {recent.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div>
              <div className="font-semibold">{r.kind === 'in' ? 'Clock in' : 'Clock out'} · {fmtDayShort(r.work_date)} {fmt12(klTime(r.requested_at))}</div>
              <div className="text-xs text-foreground/50">{r.reason}{r.decision_note && ` · Owner: ${r.decision_note}`}</div>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={r.status === 'approved' ? 'green' : r.status === 'rejected' ? 'red' : r.status === 'pending' ? 'yellow' : 'zinc'}>{r.status}</Badge>
              {r.status === 'pending' && <Button variant="ghost" className="min-h-9 px-2" onClick={() => void act.run(() => api.cancelAttendanceRequest(r.id)).then(onDone)}>Cancel</Button>}
            </div>
          </div>
        ))}
      </div>
    </CardContent></Card>
  )
}

/** Installation site check-in, linked to the job. Separate from daily attendance (no double counting). */
function SiteJobs({ settings }: { settings: AttendanceSettings | null }) {
  const me = useMe()
  const enabled = !!settings?.site_checkin_enabled
  const { data: orders } = useAsync(() => (enabled ? api.listOrders({ mine: true }) : Promise.resolve([])), [enabled])
  const jobs = (orders ?? []).filter((o) => o.needs_installation && ['production', 'installation', 'ready_for_collection'].includes(o.status) && o.assignees.some((a) => a.user_id === me.profile.id && a.job_type === 'installation'))
  const today = klDay()
  const { data: checks, reload } = useAsync(() => (jobs.length ? api.listSiteCheckins({ from: today, to: today, userId: me.profile.id }) : Promise.resolve([])), [jobs.length, today])
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ id: string; ok: boolean; text: string } | null>(null)
  if (!enabled || !jobs.length) return null

  async function check(orderId: string, kind: PunchKind) {
    setBusy(orderId)
    setMsg(null)
    try {
      const g = api.mode === 'demo' ? { lat: 3.139 + 0.0001, lng: 101.6869, accuracy: 15 } : await getLocationOnce()
      const r = await api.siteCheck(orderId, kind, g)
      setMsg({ id: orderId, ok: true, text: `${kind === 'in' ? 'Checked in' : 'Checked out'} · ${Math.round(r.distance_m ?? 0)} m from the site` })
      void reload()
    } catch (e) {
      setMsg({ id: orderId, ok: false, text: explainPunchError(e instanceof Error ? e.message : String(e)).text })
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card><CardHeader><CardTitle>My installation jobs · site check-in</CardTitle></CardHeader><CardContent>
      <p className="mb-2 text-xs text-foreground/50">For the job record only. It does not change your daily clock in / out.{api.mode === 'demo' && ' Demo: uses a mock point at the site.'}</p>
      <div className="divide-y divide-foreground/5">
        {jobs.map((o) => {
          const last = (checks ?? []).filter((c) => c.order_id === o.id).sort((a, b) => a.at.localeCompare(b.at)).at(-1)
          const inSite = last?.kind === 'in'
          return (
            <div key={o.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold"><span className="font-mono">{o.order_no}</span> · {o.title}</div>
                  <div className="text-xs text-foreground/50">{last ? `${inSite ? 'At site since' : 'Left site at'} ${fmt12(klTime(last.at))}` : 'Not checked in today'}</div>
                </div>
                <Button variant={inSite ? 'dark' : 'default'} busy={busy === o.id} onClick={() => void check(o.id, inSite ? 'out' : 'in')}>
                  {inSite ? 'Check out of site' : 'Check in at site'}
                </Button>
              </div>
              {msg?.id === o.id && <p className={`mt-2 text-sm ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.text}</p>}
            </div>
          )
        })}
      </div>
    </CardContent></Card>
  )
}

// ---------- Leave (everyone) ----------
export function LeavePage() {
  const me = useMe()
  const { data: list, reload, loading } = useAsync(() => api.listLeave({ userId: me.profile.id }), [])
  const { data: closed } = useAsync(() => scheduleSettings().then((s) => s.closed_dates), [], false)
  const [v, setV] = useState({ type: 'annual' as LeaveType, from: '', to: '', reason: '' })
  const act = useAction()
  const cancel = useAction()
  const days = v.from && v.to && v.to >= v.from ? leaveWorkingDays({ start_date: v.from, end_date: v.to }, closed ?? []) : 0
  return (
    <div className="space-y-4">
      <PageHeader title="Leave" subtitle="Apply for leave. The Owner approves it." />
      <LeaveBalance userId={me.profile.id} isOwner={false} />
      <Card><CardHeader><CardTitle>Apply for leave</CardTitle></CardHeader><CardContent>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            void act.run(() => api.requestLeave(v.type, v.from, v.to || v.from, v.reason)).then((ok) => {
              if (ok) {
                setV({ type: 'annual', from: '', to: '', reason: '' })
                void reload()
              }
            })
          }}
        >
          <Field label="Type">
            <NativeSelect value={v.type} onChange={(e) => setV({ ...v, type: e.target.value as LeaveType })}>
              {Object.entries(LEAVE_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </NativeSelect>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From"><DatePicker value={v.from} onChange={(d) => setV({ ...v, from: d, to: v.to && v.to >= d ? v.to : d })} required /></Field>
            <Field label="To"><DatePicker value={v.to} min={v.from || undefined} onChange={(d) => setV({ ...v, to: d })} required /></Field>
          </div>
          <div className="sm:col-span-2"><Field label="Reason"><Textarea value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></Field></div>
          <div className="sm:col-span-2 text-sm text-foreground/60">{days ? `${days} working day${days > 1 ? 's' : ''} (Fridays and public holidays not counted)` : ''}</div>
          <div className="sm:col-span-2"><ErrorBox error={act.error} /></div>
          <div><Button busy={act.busy}>Apply</Button></div>
        </form>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>My leave</CardTitle></CardHeader><CardContent>
        <ErrorBox error={cancel.error} />
        {loading ? <Loading /> : <LeaveList list={list ?? []} closed={closed ?? []} onCancel={(id) => void cancel.run(() => api.cancelLeave(id)).then(() => reload())} />}
      </CardContent></Card>
    </div>
  )
}


export function LeaveList({ list, closed, onCancel, onDecide, showName }: { list: Awaited<ReturnType<typeof api.listLeave>>; closed: string[]; onCancel?: (id: string) => void; onDecide?: (id: string, approve: boolean) => void; showName?: boolean }) {
  const today = klDay()
  if (!list.length) return <Empty><EmptyDescription>No leave.</EmptyDescription></Empty>
  return (
    <div className="divide-y divide-foreground/5 text-sm">
      {list.map((l) => (
        <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div>
            <div className="font-semibold">{showName && `${l.user_name} · `}{LEAVE_TYPES[l.leave_type]} · {fmtDayShort(l.start_date)}{l.end_date !== l.start_date && ` – ${fmtDayShort(l.end_date)}`}</div>
            <div className="text-xs text-foreground/50">{leaveWorkingDays(l, closed)} working day(s){l.reason && ` · ${l.reason}`}{l.decision_note && ` · Owner: ${l.decision_note}`} · applied {formatDateTime(l.created_at)}</div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={l.status === 'approved' ? 'green' : l.status === 'rejected' ? 'red' : l.status === 'pending' ? 'yellow' : 'zinc'}>{l.status}</Badge>
            {onDecide && l.status === 'pending' && (
              <>
                <Button className="min-h-9 px-3" onClick={() => onDecide(l.id, true)}>Approve</Button>
                <Button variant="outline" className="min-h-9 px-3" onClick={() => onDecide(l.id, false)}>Reject</Button>
              </>
            )}
            {onCancel && (l.status === 'pending' || (l.status === 'approved' && l.start_date > today)) && <Button variant="ghost" className="min-h-9 px-2" onClick={() => onCancel(l.id)}>Cancel</Button>}
          </div>
        </div>
      ))}
    </div>
  )
}

