// Phase 3: Owner attendance screens. The database refuses these calls for anyone else.
import { DatePicker } from '../../components/DatePicker'
import { ChevronLeftIcon, ExternalLinkIcon } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { scheduleSettings } from '../../components/ScheduleDateTime'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox, Loading, PageHeader } from '@/components/app'
import { api } from '../../data/api'
import {
  addDays,
  DAY_STATUS_LABELS,
  DAY_STATUS_TONE,
  dayRow,
  daysBetween,
  hoursText,
  klDay,
  klTime,
  METHOD_LABELS,
  summarise,
  toCsv,
  trackedFrom,
  type AttendanceSettings,
  type DayRow,
  type DayStatus,
  type PunchKind,
} from '../../lib/attendance'
import { formatDateTime } from '../../lib/format'
import { getLocationOnce } from '../../lib/geo'
import type { Profile } from '../../lib/types'
import { useAction, useAsync } from '../../lib/useAsync'
import { fmt12, fmtDayLong, fmtDayShort, LeaveList, scheduleText } from './Attendance'

/** Staff whose attendance is tracked: active, not the Owner. */
export const trackedStaff = (ps: Profile[]) => ps.filter((p) => p.active && p.role !== 'owner').sort((a, b) => a.full_name.localeCompare(b.full_name))

export function useAttendanceData(from: string, to: string, userId?: string) {
  const profiles = useAsync(() => api.listProfiles(), [])
  const settings = useAsync(() => api.getAttendanceSettings(), [])
  const closed = useAsync(() => scheduleSettings(true).then((s) => s.closed_dates), [], false)
  const punches = useAsync(() => api.listPunches({ from, to, userId }), [from, to, userId])
  const leaves = useAsync(() => api.listLeave({ from, to, userId }), [from, to, userId])
  const staff = trackedStaff(profiles.data ?? []).filter((p) => !userId || p.id === userId)
  const rows = useMemo(() => {
    if (!punches.data || !leaves.data || !settings.data) return null
    const now = new Date()
    return staff.flatMap((p) => daysBetween(from, to).filter((d) => d >= trackedFrom(p)).map((d) => dayRow(p.id, d, punches.data!, leaves.data!, settings.data!, closed.data ?? [], now)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [punches.data, leaves.data, settings.data, closed.data, profiles.data, from, to])
  return {
    staff,
    rows,
    closed: closed.data ?? [],
    settings: settings.data,
    error: profiles.error ?? settings.error ?? punches.error ?? leaves.error,
    reload: () => {
      void punches.reload()
      void leaves.reload()
    },
  }
}

const STATUS_ORDER: DayStatus[] = ['present', 'late', 'not_in_yet', 'absent', 'on_leave', 'worked_off_day', 'off', 'holiday']

export function TeamToday() {
  const [day, setDay] = useState(klDay())
  const { staff, rows, closed, error, reload } = useAttendanceData(day, day)
  const { data: pendingReq } = useAsync(() => api.listAttendanceRequests(true), [])
  const { data: pendingLeave } = useAsync(() => api.listLeave({ onlyPending: true }), [])
  const { data: sites } = useAsync(() => api.listSiteCheckins({ from: day, to: day }), [day])
  const [correct, setCorrect] = useState<DayRow | null>(null)
  const name = (id: string) => staff.find((s) => s.id === id)?.full_name ?? '?'
  const counts = STATUS_ORDER.map((s) => [s, (rows ?? []).filter((r) => r.status === s).length] as const).filter(([, n]) => n > 0)
  const pending = (pendingReq?.length ?? 0) + (pendingLeave?.length ?? 0)

  return (
    <div className="space-y-4">
      <PageHeader title="Team attendance" subtitle={`${fmtDayLong(day)} · ${scheduleText(day, closed)}`} action={<DatePicker allowClosed className="w-60" label="Day" value={day} max={klDay()} onChange={(d) => setDay(d || klDay())} />} />
      <ErrorBox error={error} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {counts.map(([s, n]) => (
          <div key={s} className={`rounded-2xl p-4 ${s === 'absent' ? 'bg-red-600 text-white' : s === 'late' ? 'bg-brand' : 'bg-card'}`}>
            <div className="text-3xl font-semibold">{n}</div>
            <div className="text-sm">{DAY_STATUS_LABELS[s]}</div>
          </div>
        ))}
        {pending > 0 && (
          <Link to="/attendance/requests" className="rounded-2xl bg-ink p-4 text-white">
            <div className="text-3xl font-semibold text-brand">{pending}</div>
            <div className="text-sm">Requests waiting for you</div>
          </Link>
        )}
      </div>
      <Card><CardContent>
        {!rows ? <Loading /> : !rows.length ? <Empty><EmptyDescription>No staff yet.</EmptyDescription></Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-xs text-foreground/50">
                  <th className="py-2">Staff</th>
                  <th>Status</th>
                  <th>Clock in</th>
                  <th>Clock out</th>
                  <th>Worked</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/5">
                {rows.map((r) => (
                  <tr key={r.user_id}>
                    <td className="py-2.5 font-semibold">{name(r.user_id)}</td>
                    <td><Badge variant={DAY_STATUS_TONE[r.status]}>{DAY_STATUS_LABELS[r.status]}{r.status === 'late' ? ` ${r.late_min}m` : ''}</Badge></td>
                    <td><PunchCell p={r.in} /></td>
                    <td><PunchCell p={r.out} /></td>
                    <td>{r.worked_min != null ? hoursText(r.worked_min) : '–'}{r.extra_min > 0 && <div className="text-xs text-foreground/50">+{hoursText(r.extra_min)} extra</div>}</td>
                    <td className="text-right"><Button variant="ghost" className="min-h-9 px-2" onClick={() => setCorrect(r)}>Correct</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent></Card>
      {!!sites?.length && (
        <Card><CardHeader><CardTitle>Installation site check-ins</CardTitle></CardHeader><CardContent>
          <div className="divide-y divide-foreground/5 text-sm">
            {sites.map((c) => (
              <div key={c.id} className="flex justify-between gap-2 py-2">
                <div>{c.user_name} · {c.kind === 'in' ? 'checked in' : 'checked out'} · <Link className="font-mono underline" to={`/orders/${c.order_id}`}>{c.order_no}</Link></div>
                <div className="text-foreground/60">{fmt12(klTime(c.at))}{c.distance_m != null && ` · ${Math.round(c.distance_m)} m`}</div>
              </div>
            ))}
          </div>
        </CardContent></Card>
      )}
      {correct && <CorrectModal row={correct} name={name(correct.user_id)} onClose={() => setCorrect(null)} onDone={reload} />}
    </div>
  )
}

function PunchCell({ p }: { p: DayRow['in'] }) {
  if (!p) return <span className="text-foreground/40">–</span>
  return (
    <div>
      <div className="font-semibold">{fmt12(klTime(p.at))}</div>
      <div className="text-xs text-foreground/50">
        {METHOD_LABELS[p.method]}
        {p.distance_m != null && ` · ${Math.round(p.distance_m)} m`}
        {p.accuracy_m != null && ` · ±${Math.round(p.accuracy_m)} m`}
      </div>
    </div>
  )
}

export function CorrectModal({ row, name, onClose, onDone }: { row: DayRow; name: string; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState<PunchKind>(row.in ? (row.out ? 'out' : 'out') : 'in')
  const cur = kind === 'in' ? row.in : row.out
  const [time, setTime] = useState(cur ? klTime(cur.at) : kind === 'in' ? (row.schedule?.start ?? '09:00') : (row.schedule?.end ?? '18:00'))
  const [remove, setRemove] = useState(false)
  const [reason, setReason] = useState('')
  const act = useAction()
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}><DialogContent><DialogHeader><DialogTitle>{`Correct · ${name} · ${fmtDayShort(row.day)}`}</DialogTitle></DialogHeader>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          void act.run(() => api.correctAttendance(row.user_id, row.day, kind, remove ? null : time, reason)).then((ok) => {
            if (ok) {
              onDone()
              onClose()
            }
          })
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Punch">
            <NativeSelect value={kind} onChange={(e) => { const k = e.target.value as PunchKind; setKind(k); const c = k === 'in' ? row.in : row.out; if (c) setTime(klTime(c.at)) }}>
              <option value="in">Clock in</option>
              <option value="out">Clock out</option>
            </NativeSelect>
          </Field>
          <Field label="Correct time"><Input type="time" value={time} disabled={remove} onChange={(e) => setTime(e.target.value)} /></Field>
        </div>
        <p className="text-xs text-foreground/50">Current: {cur ? `${fmt12(klTime(cur.at))} (${METHOD_LABELS[cur.method]})` : 'none'}. The original stays on record, marked as replaced, with your reason.</p>
        {cur && <Label className="min-h-11 gap-3 font-normal"><Switch checked={remove} onCheckedChange={setRemove} />Remove this punch instead (no new time)</Label>}
        <Field label="Reason (required)"><Input value={reason} onChange={(e) => setReason(e.target.value)} required /></Field>
        <ErrorBox error={act.error} />
        <div className="flex gap-2">
          <Button busy={act.busy}>Save correction</Button>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </DialogContent></Dialog>
  )
}

export function RequestsPage() {
  const { data: reqs, reload: r1, loading } = useAsync(() => api.listAttendanceRequests(), [])
  const { data: leaves, reload: r2 } = useAsync(() => api.listLeave({ from: addDays(klDay(), -60) }), [])
  const { data: closed } = useAsync(() => scheduleSettings().then((s) => s.closed_dates), [], false)
  const act = useAction()
  const [note, setNote] = useState('')
  const pending = (reqs ?? []).filter((r) => r.status === 'pending')
  const decided = (reqs ?? []).filter((r) => r.status !== 'pending').slice(0, 15)
  const decide = (f: () => Promise<void>) => void act.run(f).then(() => { void r1(); void r2(); setNote('') })
  return (
    <div className="space-y-4">
      <PageHeader title="Requests" subtitle="Manual attendance requests and leave. Approving creates the record; the original data is never deleted." />
      <ErrorBox error={act.error} />
      <Field label="Note to staff (optional, used for the next decision)"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <Card><CardHeader><CardTitle>{`Attendance requests (${pending.length} pending)`}</CardTitle></CardHeader><CardContent>
        {loading ? <Loading /> : !pending.length ? <Empty><EmptyDescription>Nothing waiting.</EmptyDescription></Empty> : (
          <div className="divide-y divide-foreground/5 text-sm">
            {pending.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <div className="font-semibold">{r.user_name} · {r.kind === 'in' ? 'Clock in' : 'Clock out'} at {fmt12(klTime(r.requested_at))} · {fmtDayShort(r.work_date)}</div>
                  <div className="text-xs text-foreground/50">{r.reason} · sent {formatDateTime(r.created_at)}</div>
                </div>
                <div className="flex gap-2">
                  <Button className="min-h-9 px-3" busy={act.busy} onClick={() => decide(() => api.decideAttendanceRequest(r.id, true, note))}>Approve</Button>
                  <Button variant="outline" className="min-h-9 px-3" disabled={act.busy} onClick={() => decide(() => api.decideAttendanceRequest(r.id, false, note))}>Reject</Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Leave</CardTitle></CardHeader><CardContent>
        <LeaveList list={leaves ?? []} closed={closed ?? []} showName onDecide={(id, ok) => decide(() => api.decideLeave(id, ok, note))} />
      </CardContent></Card>
      {!!decided.length && (
        <Card><CardHeader><CardTitle>Recently decided attendance requests</CardTitle></CardHeader><CardContent>
          <div className="divide-y divide-foreground/5 text-sm">
            {decided.map((r) => (
              <div key={r.id} className="flex justify-between gap-2 py-2">
                <div>{r.user_name} · {r.kind} {fmt12(klTime(r.requested_at))} · {fmtDayShort(r.work_date)}</div>
                <Badge variant={r.status === 'approved' ? 'green' : 'zinc'}>{r.status}</Badge>
              </div>
            ))}
          </div>
        </CardContent></Card>
      )}
    </div>
  )
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function ReportPage() {
  const [month, setMonth] = useState(klDay().slice(0, 7))
  const from = `${month}-01`
  const lastDay = addDays(`${addDays(from, 32).slice(0, 7)}-01`, -1)
  const to = lastDay > klDay() ? klDay() : lastDay
  const { staff, rows, error } = useAttendanceData(from, to)
  const [copied, setCopied] = useState(false)
  const sums = summarise(rows ?? [])
  const name = (id: string) => staff.find((s) => s.id === id)?.full_name ?? '?'
  const csvSummary = toCsv([
    ['Staff', 'Working days', 'Present', 'Late', 'Absent', 'On leave', 'Hours worked', 'Extra time (hours)', 'Days not GPS-verified'],
    ...sums.map((s) => [name(s.user_id), s.working_days, s.present, s.late, s.absent, s.on_leave, (s.worked_min / 60).toFixed(2), (s.extra_min / 60).toFixed(2), s.unverified]),
  ])
  const csvDaily = toCsv([
    ['Date', 'Staff', 'Status', 'Clock in', 'In method', 'In distance (m)', 'Clock out', 'Out method', 'Worked (hours)', 'Late (min)', 'Extra (hours)', 'Leave'],
    ...(rows ?? []).filter((r) => r.status !== 'upcoming').map((r) => [
      r.day, name(r.user_id), DAY_STATUS_LABELS[r.status], r.in ? klTime(r.in.at) : '', r.in ? METHOD_LABELS[r.in.method] : '', r.in?.distance_m ?? '',
      r.out ? klTime(r.out.at) : '', r.out ? METHOD_LABELS[r.out.method] : '', r.worked_min != null ? (r.worked_min / 60).toFixed(2) : '', r.late_min || '', r.extra_min ? (r.extra_min / 60).toFixed(2) : '', r.leave?.leave_type ?? '',
    ]),
  ])
  return (
    <div className="space-y-4">
      <PageHeader
        title="Monthly attendance report"
        subtitle={`${from} to ${to}. Extra time is shown only; it is not paid or calculated automatically.`}
        action={<Input className="w-auto" type="month" value={month} max={klDay().slice(0, 7)} onChange={(e) => setMonth(e.target.value || klDay().slice(0, 7))} />}
      />
      <ErrorBox error={error} />
      <div className="flex flex-wrap gap-2">
        <Button variant="dark" onClick={() => download(`attendance-summary-${month}.csv`, csvSummary)}>Export summary (CSV)</Button>
        <Button variant="outline" onClick={() => download(`attendance-daily-${month}.csv`, csvDaily)}>Export daily records (CSV)</Button>
        <Button variant="ghost" onClick={() => void navigator.clipboard?.writeText(csvSummary).then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Copied' : 'Copy summary'}</Button>
      </div>
      <Card><CardContent>
        {!rows ? <Loading /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-xs text-foreground/50">
                  <th className="py-2">Staff</th><th>Work days</th><th>Present</th><th>Late</th><th>Absent</th><th>Leave</th><th>Worked</th><th>Extra</th><th>Not verified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/5">
                {sums.map((s) => (
                  <tr key={s.user_id}>
                    <td className="py-2.5 font-semibold"><Link className="underline" to={`/staff/${s.user_id}`}>{name(s.user_id)}</Link></td>
                    <td>{s.working_days}</td>
                    <td>{s.present}</td>
                    <td>{s.late ? <Badge variant="yellow">{s.late}</Badge> : 0}</td>
                    <td>{s.absent ? <Badge variant="red">{s.absent}</Badge> : 0}</td>
                    <td>{s.on_leave}</td>
                    <td>{hoursText(s.worked_min)}</td>
                    <td>{s.extra_min ? hoursText(s.extra_min) : '–'}</td>
                    <td>{s.unverified || '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent></Card>
    </div>
  )
}

export function AttendanceSettingsPage() {
  const { data, error, reload } = useAsync(() => api.getAttendanceSettings(), [])
  const [s, setS] = useState<AttendanceSettings | null>(null)
  const act = useAction()
  const qr = useAction()
  const locAct = useAction()
  const [saved, setSaved] = useState(false)
  const [purged, setPurged] = useState<number | null>(null)
  const nav = useNavigate()
  useEffect(() => {
    if (data) setS(data)
  }, [data])
  if (!s) return error ? <ErrorBox error={error} /> : <Loading />
  const set = (p: Partial<AttendanceSettings>) => {
    setS({ ...s, ...p })
    setSaved(false)
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Attendance settings" subtitle="Owner only. Work hours: Sun–Thu 9am–6pm (break 1–2pm), Saturday 9am–1pm, Friday closed. Public holidays: Settings › Schedule." />
      <Card><CardHeader><CardTitle>Office location (GPS geofence)</CardTitle></CardHeader><CardContent>
        <div className="space-y-3">
          <Label className="min-h-11 gap-3 font-normal"><Switch checked={s.gps_required} onCheckedChange={(v) => set({ gps_required: v })} />GPS check required to clock in / out (recommended)</Label>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Field label="Office latitude"><Input type="number" step="0.000001" value={s.office_lat ?? ''} onChange={(e) => set({ office_lat: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
            <Field label="Office longitude"><Input type="number" step="0.000001" value={s.office_lng ?? ''} onChange={(e) => set({ office_lng: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
            <Field label="Radius (m)" hint="Confirmed 50 m. Adjust after testing on site."><Input type="number" min={10} max={1000} value={s.radius_m} onChange={(e) => set({ radius_m: Number(e.target.value) })} /></Field>
            <Field label="Accept GPS accuracy up to (m)"><Input type="number" min={10} max={1000} value={s.max_accuracy_m} onChange={(e) => set({ max_accuracy_m: Number(e.target.value) })} /></Field>
          </div>
          <Button variant="outline" busy={locAct.busy} onClick={() => void locAct.run(async () => { const g = await getLocationOnce(); set({ office_lat: Math.round(g.lat * 1e6) / 1e6, office_lng: Math.round(g.lng * 1e6) / 1e6 }) })}>
            Use my current location (stand inside the office)
          </Button>
          <ErrorBox error={locAct.error} />
          {s.office_lat != null && s.office_lng != null && (
            <a className="block text-sm underline" href={`https://www.google.com/maps?q=${s.office_lat},${s.office_lng}`} target="_blank" rel="noreferrer">Check this point on Google Maps <ExternalLinkIcon className="inline size-3.5 align-baseline" /></a>
          )}
        </div>
      </CardContent></Card>

      <Card><CardHeader><CardTitle>Office QR code (optional extra step)</CardTitle></CardHeader><CardContent>
        <div className="space-y-3 text-sm">
          <p className="text-foreground/60">A static QR poster at the office. Staff scan it with the live camera after the GPS check. It can be copied or photographed, so it is a simple extra step, not proof of presence.</p>
          <p>Status: {s.qr_active ? <Badge variant="green">Active since {formatDateTime(s.qr_created_at)}</Badge> : <Badge variant="zinc">No QR</Badge>}</p>
          <Label className="min-h-11 gap-3 font-normal"><Switch checked={s.qr_required} onCheckedChange={(v) => set({ qr_required: v })} disabled={!s.qr_active} />Require the QR scan (save below)</Label>
          <div className="flex flex-wrap gap-2">
            <Button variant="dark" busy={qr.busy} onClick={() => void qr.run(async () => { await api.generateOfficeQr(); await reload() })}>{s.qr_active ? 'Replace QR (old posters stop working)' : 'Generate QR'}</Button>
            {s.qr_active && <Button variant="outline" onClick={() => nav('/attendance/qr-poster')}>Print poster</Button>}
            {s.qr_active && <Button variant="destructive" disabled={qr.busy} onClick={() => void qr.run(async () => { await api.revokeOfficeQr(); await reload() })}>Revoke QR</Button>}
          </div>
          <ErrorBox error={qr.error} />
        </div>
      </CardContent></Card>

      <Card><CardHeader><CardTitle>Rules</CardTitle></CardHeader><CardContent>
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Late after start + (minutes)" hint="Confirmed: 10 minutes"><Input type="number" min={0} max={120} value={s.late_grace_min} onChange={(e) => set({ late_grace_min: Number(e.target.value) })} /></Field>
          <Field label="Keep GPS coordinates for (days)" hint="Confirmed: 90 days. Distance and result are kept."><Input type="number" min={7} max={730} value={s.location_retention_days} onChange={(e) => set({ location_retention_days: Number(e.target.value) })} /></Field>
        </div>
        <div className="mt-3"><Label className="min-h-11 gap-3 font-normal"><Switch checked={s.site_checkin_enabled} onCheckedChange={(v) => set({ site_checkin_enabled: v })} />Installation site check-in (site location is set on each order's Installation card)</Label></div>
      </CardContent></Card>

      <ErrorBox error={act.error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button busy={act.busy} onClick={() => void act.run(() => api.saveAttendanceSettings(s)).then((ok) => { setSaved(ok); if (ok) void reload() })}>Save settings</Button>
        {saved && <span className="text-sm text-green-700">Saved.</span>}
        <Button variant="ghost" onClick={() => void api.purgeOldLocations().then(setPurged)}>Remove old coordinates now</Button>
        {purged != null && <span className="text-sm text-foreground/60">{purged} record(s) cleaned.</span>}
      </div>
    </div>
  )
}

/** Print-ready office QR poster (Owner). */
export function QrPoster() {
  const { data: token, error } = useAsync(() => api.getOfficeQr(), [], false)
  const [svg, setSvg] = useState('')
  useEffect(() => {
    if (token) void QRCode.toString(token, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', width: 512 }).then(setSvg)
  }, [token])
  if (error) return <ErrorBox error={error} />
  if (token === null) return <Empty><EmptyDescription>No office QR yet. Generate one in Attendance › Settings.</EmptyDescription></Empty>
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="flex gap-2 print:hidden">
        <Link to="/attendance/settings" className="inline-flex items-center gap-1 text-sm underline"><ChevronLeftIcon className="size-4" />Back</Link>
        <Button variant="dark" className="ml-auto" onClick={() => window.print()}>Print</Button>
      </div>
      <div className="rounded-3xl border-8 border-ink bg-card p-8 text-center">
        <div className="text-3xl font-semibold">WAN ADVERTISING</div>
        <div className="text-lg font-semibold text-foreground/70">Employee Attendance</div>
        <div className="mx-auto my-6 w-72 max-w-full [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        <div className="text-xl font-semibold">Scan in the HUB app to clock in / out</div>
        <p className="mt-2 text-sm text-foreground/60">Open HUB › Attendance › Clock In. Do not share photos of this code.</p>
      </div>
    </div>
  )
}
