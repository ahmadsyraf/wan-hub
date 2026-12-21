// Digital Job Board TV pages: /display/office and /display/workshop.
// Read-only. No HUB navigation. Data comes only from the display feed (filtered on the server).

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthContext'
import { api } from '../../data/api'
import {
  approvalStatus,
  designStatus,
  INSTALL_LABELS,
  installationSchedule,
  officeBoard,
  officeRows,
  officeWorkshopRows,
  sizeText,
  workshopBoard,
  type InstallState,
} from '../../lib/displayMapping'
import { TZ } from '../../lib/format'
import type { DisplayFeed, DisplayName, DisplayOrder } from '../../lib/types'
import { isOverdue } from '../../lib/workflow'
import { readToken, saveToken, useClock, useDisplayFeed, useWakeLock, type Conn } from './useDisplayFeed'

const TITLES: Record<DisplayName, string> = { office: 'OFFICE · ORDER & DESIGN', workshop: 'WORKSHOP · PRODUCTION & INSTALLATION' }

export default function DisplayPage() {
  const { name } = useParams()
  const [params] = useSearchParams()
  const { user, loading } = useAuth()
  const display = name === 'office' || name === 'workshop' ? name : null
  const preview = params.get('preview') === '1'
  const [token, setToken] = useState(() => (display ? readToken(display) : null))
  const [notice, setNotice] = useState<string | null>(null)

  if (!display) return <Navigate to="/" replace />
  if (preview) {
    if (loading) return <Screen>Loading…</Screen>
    if (user?.profile.role !== 'owner') return <Screen>Preview is for the Owner only.</Screen>
    return <Board display={display} preview token={null} onTokenInvalid={() => {}} />
  }
  if (!token)
    return (
      <PairScreen
        display={display}
        notice={notice}
        onPaired={(t) => {
          setNotice(null)
          setToken(t)
        }}
      />
    )
  return (
    <Board
      display={display}
      preview={false}
      token={token}
      onTokenInvalid={() => {
        saveToken(display, null)
        setNotice('This screen’s access was revoked or is no longer valid. Ask the Owner for a new pairing code.')
        setToken(null)
      }}
    />
  )
}

function Screen({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-screen items-center justify-center bg-[#f4f4f2] p-8 text-center text-ink" style={{ fontSize: 'clamp(14px, 1vw, 48px)' }}>
      <div>{children}</div>
    </div>
  )
}

function Brand({ onYellow }: { onYellow?: boolean }) {
  return (
    <div className="flex items-center gap-[0.6em]">
      <div className={`flex h-[2.4em] w-[2.4em] items-center justify-center rounded-[0.4em] text-[1.3em] font-bold ${onYellow ? 'bg-ink text-brand' : 'bg-brand text-ink'}`}>W</div>
      <div className="leading-tight">
        <div className="text-[1.25em] font-bold tracking-wide text-ink">WAN ADVERTISING</div>
        <div className={`text-[0.8em] font-semibold ${onYellow ? 'text-black/75' : 'text-black/60'}`}>Print &amp; Signs</div>
      </div>
    </div>
  )
}

function PairScreen({ display, notice, onPaired }: { display: DisplayName; notice: string | null; onPaired: (t: string) => void }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const r = await api.pairDisplay(code)
      saveToken(r.display, r.token)
      if (r.display !== display) nav(`/display/${r.display}`, { replace: true })
      onPaired(r.token)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex h-screen flex-col items-center justify-center gap-[2em] bg-[#f4f4f2] p-8 text-ink" style={{ fontSize: 'clamp(14px, 1vw, 48px)' }}>
      <Brand />
      <div className="text-center">
        <div className="text-[2em] font-bold text-ink">{TITLES[display]}</div>
        <p className="mt-[0.5em] text-[1.1em] text-black/65">Pair this screen: the Owner opens HUB › Settings › Displays › Add device, then type the 6-digit code here.</p>
      </div>
      {notice && <div className="rounded-[0.5em] bg-red-700 px-[1em] py-[0.6em] text-[1.1em] text-white">{notice}</div>}
      <form
        className="flex gap-[0.8em]"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <input
          aria-label="Pairing code"
          inputMode="numeric"
          autoFocus
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          className="w-[8em] rounded-[0.4em] bg-white px-[0.5em] py-[0.2em] text-center font-mono ring-2 ring-black/20 text-[2.4em] tracking-[0.2em] text-ink outline-none focus:ring-4 focus:ring-brand"
        />
        <button disabled={code.length !== 6 || busy} className="rounded-[0.4em] bg-brand px-[1.2em] text-[1.4em] font-bold text-ink disabled:opacity-50">
          {busy ? 'Pairing…' : 'Pair'}
        </button>
      </form>
      {error && <div className="text-[1.2em] font-semibold text-red-600">{error}</div>}
    </div>
  )
}

// ---------------------------------------------------------------------------

function Board({ display, preview, token, onTokenInvalid }: { display: DisplayName; preview: boolean; token: string | null; onTokenInvalid: () => void }) {
  const { feed, conn, lastSync, fatal } = useDisplayFeed(display, { preview, token, onTokenInvalid })
  const now = useClock()
  useWakeLock()
  const rotation = feed?.settings.rotation_seconds ?? 15
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const iv = window.setInterval(() => setTick((t) => t + 1), rotation * 1000)
    return () => window.clearInterval(iv)
  }, [rotation])
  const stale = !lastSync || now.getTime() - lastSync.getTime() > 60_000

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#f4f4f2] text-ink" style={{ fontSize: 'clamp(11px, 0.83vw, 48px)' }}>
      <Header display={display} now={now} conn={conn} lastSync={lastSync} preview={preview} />
      {conn !== 'live' && feed && stale && (
        <div className="bg-red-700 px-[1.5em] py-[0.4em] text-center text-[1.3em] font-bold text-white">
          OFFLINE · data may be outdated · last updated {lastSync ? fmtTime(lastSync) : '–'} · reconnecting automatically
        </div>
      )}
      {fatal === 'DISPLAY_DISABLED' ? (
        <Screen>
          <div className="text-[2em] font-bold">This display is turned off</div>
          <div className="mt-[0.5em] text-[1.2em] text-black/60">The Owner can turn it on in HUB › Settings › Displays.</div>
        </Screen>
      ) : !feed ? (
        <div className="flex flex-1 items-center justify-center text-[2em]">{conn === 'connecting' ? 'Loading…' : 'Cannot reach HUB. Retrying…'}</div>
      ) : display === 'office' ? (
        <OfficeBoard feed={feed} now={now} tick={tick} />
      ) : (
        <WorkshopBoard feed={feed} now={now} tick={tick} />
      )}
      <FullscreenHint />
    </div>
  )
}

const fmtTime = (d: Date) => d.toLocaleTimeString('en-MY', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })

function Header({ display, now, conn, lastSync, preview }: { display: DisplayName; now: Date; conn: Conn; lastSync: Date | null; preview: boolean }) {
  const dot: Record<Conn, [string, string]> = {
    live: ['bg-green-500', 'LIVE'],
    connecting: ['bg-yellow-400', 'CONNECTING'],
    reconnecting: ['bg-yellow-400', 'RECONNECTING'],
    offline: ['bg-red-500', 'OFFLINE'],
  }
  return (
    <header className="flex items-center justify-between gap-[1.5em] border-b-[0.25em] border-ink bg-brand px-[1.5em] py-[0.7em] shadow-sm">
      <Brand onYellow />
      <div className="text-center">
        <div className="text-[1.6em] font-bold tracking-wide text-ink">{TITLES[display]}</div>
        {preview && (
          <div className="mt-[0.2em] flex items-center justify-center gap-[0.6em] text-[0.9em] font-semibold text-ink">
            OWNER PREVIEW
            <Link to="/settings/displays" className="rounded-[0.3em] bg-ink px-[0.6em] py-[0.1em] text-brand hover:bg-charcoal">
              ✕ Exit preview
            </Link>
          </div>
        )}
      </div>
      <div className="flex items-center gap-[1.5em] text-right">
        <div>
          <div className="flex items-center justify-end gap-[0.4em] text-[1em] font-bold">
            <span className={`inline-block h-[0.8em] w-[0.8em] rounded-full ${dot[conn][0]}`} />
            {dot[conn][1]}
          </div>
          <div className="text-[0.85em] text-black/75">Updated {lastSync ? fmtTime(lastSync) : '–'}</div>
        </div>
        <div>
          <div className="font-mono text-[2em] font-bold leading-none text-ink">
            {now.toLocaleTimeString('en-MY', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}
          </div>
          <div className="text-[0.9em] text-black/80">{now.toLocaleDateString('en-MY', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
        </div>
      </div>
    </header>
  )
}

function FullscreenHint() {
  const [show, setShow] = useState(() => !!document.fullscreenEnabled && !document.fullscreenElement)
  useEffect(() => {
    if (!show) return
    const go = () => {
      setShow(false)
      document.documentElement.requestFullscreen?.().catch(() => {})
    }
    window.addEventListener('keydown', go, { once: true })
    window.addEventListener('pointerdown', go, { once: true })
    const t = window.setTimeout(() => setShow(false), 20_000)
    return () => {
      window.removeEventListener('keydown', go)
      window.removeEventListener('pointerdown', go)
      window.clearTimeout(t)
    }
  }, [show])
  if (!show) return null
  return <div className="pointer-events-none fixed bottom-[1em] left-1/2 -translate-x-1/2 rounded-full bg-brand px-[1.2em] py-[0.4em] text-[1.1em] font-bold text-ink shadow-lg">Tap the screen or press any key for fullscreen</div>
}

// ---------- shared pieces ----------

type Tone = 'grey' | 'blue' | 'yellow' | 'orange' | 'red' | 'green'
const toneCls: Record<Tone, string> = {
  grey: 'bg-zinc-600 text-white',
  blue: 'bg-blue-600 text-white',
  yellow: 'bg-brand text-ink',
  orange: 'bg-orange-500 text-ink',
  red: 'bg-red-600 text-white',
  green: 'bg-green-600 text-white',
}
const Tag = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className={`inline-block whitespace-nowrap rounded-[0.3em] px-[0.45em] py-[0.05em] text-[0.85em] font-bold ${toneCls[tone]}`}>{children}</span>
)

function Summary({ items }: { items: { label: string; value: number; tone?: string }[] }) {
  const valCls = (t?: string, v?: number) => (t === 'red' && v ? 'text-red-600' : t === 'orange' && v ? 'text-orange-600' : t === 'green' ? 'text-green-700' : t === 'yellow' ? 'text-amber-600' : 'text-ink')
  return (
    <div className="grid gap-[0.8em] px-[1.2em] pt-[1em]" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((s) => (
        <div key={s.label} className={`rounded-[0.6em] bg-white shadow-sm ring-1 ring-black/10 px-[1em] py-[0.6em] ${s.tone === 'red' && s.value ? 'ring-[0.15em] ring-red-500' : ''}`}>
          <div className={`text-[3.4em] font-bold leading-none ${valCls(s.tone, s.value)}`}>{s.value}</div>
          <div className="mt-[0.3em] text-[1.05em] font-medium text-black/70">{s.label}</div>
        </div>
      ))}
    </div>
  )
}

function dueText(o: DisplayOrder, now: Date): { text: string; tone: Tone | null } {
  if (!o.deadline) return { text: 'No deadline', tone: null }
  const d = new Date(o.deadline)
  if (isOverdue(o, now)) {
    const h = Math.floor((now.getTime() - d.getTime()) / 3600_000)
    return { text: `${h >= 24 ? `${Math.floor(h / 24)}d` : `${Math.max(h, 1)}h`} late`, tone: 'red' }
  }
  const sameDay = d.toLocaleDateString('en-MY', { timeZone: TZ }) === now.toLocaleDateString('en-MY', { timeZone: TZ })
  return {
    text: sameDay ? `Due today ${fmtTime(d)}` : `Due ${d.toLocaleDateString('en-MY', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' })}`,
    tone: null,
  }
}

/** Splits a list into pages that fit the column height; rotates with the global tick. */
function PagedColumn<T>({ items, unitEm, tick, render, keyOf, empty = 'None' }: { items: T[]; unitEm: number; tick: number; render: (t: T) => ReactNode; keyOf: (t: T) => string; empty?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [perPage, setPerPage] = useState(4)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const fontPx = parseFloat(getComputedStyle(el).fontSize) || 16
      setPerPage(Math.max(1, Math.floor((el.clientHeight + 0.6 * fontPx) / (unitEm * fontPx))))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [unitEm])
  const pages = Math.max(1, Math.ceil(items.length / perPage))
  const page = tick % pages
  const shown = items.slice(page * perPage, page * perPage + perPage)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={ref} className="flex min-h-0 flex-1 flex-col gap-[0.6em] overflow-hidden">
        {items.length === 0 ? <div className="pt-[0.5em] text-center text-[1.1em] text-black/35">{empty}</div> : shown.map((t) => <div key={keyOf(t)}>{render(t)}</div>)}
      </div>
      {pages > 1 && <div className="pt-[0.3em] text-center text-[0.95em] font-semibold text-black/60">Page {page + 1} of {pages}</div>}
    </div>
  )
}

const cardEdge = (o: DisplayOrder, now: Date) => (isOverdue(o, now) ? 'border-l-red-500' : o.priority === 'urgent' ? 'border-l-orange-500' : 'border-l-transparent')
const names = (o: DisplayOrder, job: string) => o.assignees.filter((a) => a.job_type === job).map((a) => a.name).join(', ')

// ---------- Office ----------

const OFFICE_TONES: Record<string, Tone> = {
  new: 'grey',
  pending_design: 'grey',
  designing: 'blue',
  awaiting_approval: 'yellow',
  ready_for_production: 'blue',
  ready_for_collection: 'green',
}

function OfficeBoard({ feed, now, tick }: { feed: DisplayFeed; now: Date; tick: number }) {
  const b = officeBoard(feed, now)
  const rows = officeRows(feed, now)
  return (
    <>
      <Summary items={b.summary} />
      <div className="flex min-h-0 flex-1 flex-col gap-[0.8em] p-[1.2em]">
        <section className="flex min-h-0 flex-1 flex-col rounded-[0.6em] bg-[#e8e8e4] p-[0.7em]">
          <h2 className="mb-[0.4em] flex items-center justify-between border-b-[0.2em] border-brand pb-[0.3em] text-[1.25em] font-bold text-ink">
            <span>Order Schedule</span>
            <span className="rounded-full bg-black/10 px-[0.5em] text-[0.9em]">{rows.length}</span>
          </h2>
          <div className={`grid ${OFFICE_COLS} gap-[0.8em] border-l-[0.35em] border-l-transparent px-[0.6em] pb-[0.3em] text-[1.1em] font-semibold uppercase text-black/45 [&>span]:text-[0.8em]`}>
            <span>Order</span>
            <span>Job</span>
            <span>Customer</span>
            <span>Status</span>
            <span>Designer</span>
            <span>Design / Approval</span>
            <span>Due</span>
          </div>
          <PagedColumn items={rows} unitEm={2.9} tick={tick} empty="No orders" keyOf={(r) => r.order.id} render={(r) => <OfficeRow o={r.order} sectionKey={r.key} label={r.label} now={now} />} />
        </section>
        <OfficeWorkshopTable feed={feed} now={now} tick={tick} />
      </div>
    </>
  )
}

const OFFICE_COLS = 'grid-cols-[9em_minmax(0,2fr)_minmax(0,1.5fr)_15em_minmax(0,1.1fr)_minmax(0,1.3fr)_10em]'

function OfficeRow({ o, sectionKey, label, now }: { o: DisplayOrder; sectionKey: string; label: string; now: Date }) {
  const due = dueText(o, now)
  const designer = names(o, 'design')
  const item = o.items[0]
  const design = !o.needs_design
    ? 'No design needed'
    : ['new', 'design'].includes(o.status) && approvalStatus(o) !== 'Changes requested'
      ? `Design: ${designStatus(o)}`
      : `Approval: ${approvalStatus(o)}`
  return (
    <article className={`grid h-[2.5em] ${OFFICE_COLS} items-center gap-[0.8em] rounded-[0.4em] border-l-[0.35em] bg-white px-[0.6em] text-[1.1em] shadow-sm ring-1 ring-black/10 ${cardEdge(o, now)}`}>
      <span className="font-mono font-bold text-ink">{o.order_no}</span>
      <span className="truncate font-semibold text-ink">
        {o.priority === 'urgent' && <span className="mr-[0.4em]"><Tag tone="orange">URGENT</Tag></span>}
        {o.title}
        {item && <span className="font-normal text-black/55"> · {item.product}{o.items.length > 1 ? ` +${o.items.length - 1}` : ''}</span>}
      </span>
      <span className="truncate text-black/70">{o.customer_name ?? '–'}</span>
      <span className="truncate">
        <Tag tone={OFFICE_TONES[sectionKey]}>{sectionKey === 'new' ? 'New order' : label}</Tag>
      </span>
      <span className="truncate text-black/70">{designer || (o.needs_design ? 'Not assigned' : '–')}</span>
      <span className="truncate text-black/70">{design}</span>
      <span className={`whitespace-nowrap ${due.tone ? 'font-bold text-red-600' : 'text-black/80'}`}>{due.text}</span>
    </article>
  )
}

const OW_COLS = 'grid-cols-[9em_minmax(0,2fr)_minmax(0,1.5fr)_8.5em_14em_minmax(0,1.2fr)_12.5em]'

/** Office TV: production and installation in one table, so the office can answer customers. */
function OfficeWorkshopTable({ feed, now, tick }: { feed: DisplayFeed; now: Date; tick: number }) {
  const w = officeWorkshopRows(feed, now)
  type Row = { id: string; o: DisplayOrder; kind: 'Production' | 'Installation'; status: { text: string; tone: Tone }; team: string; when: { text: string; red: boolean } }
  const rows: Row[] = [
    ...w.production.map(({ order: o, key }) => {
      const due = dueText(o, now)
      const doneToday = key === 'production_completed'
      return { id: `p-${o.id}`, o, kind: 'Production' as const, status: productionStatus(o, key), team: names(o, 'production'), when: { text: doneToday ? '–' : due.text, red: !doneToday && !!due.tone } }
    }),
    ...w.installations.map(({ order: o, state }) => {
      const at = o.installation?.scheduled_at ? new Date(o.installation.scheduled_at) : null
      return {
        id: `i-${o.id}`,
        o,
        kind: 'Installation' as const,
        status: { text: INSTALL_LABELS[state], tone: INSTALL_TONE[state] },
        team: names(o, 'installation'),
        when: { text: at ? at.toLocaleString('en-MY', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–', red: state === 'late' },
      }
    }),
  ]
  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-[0.6em] bg-[#e8e8e4] p-[0.7em]">
      <h2 className="mb-[0.4em] flex items-center justify-between border-b-[0.2em] border-blue-500 pb-[0.3em] text-[1.25em] font-bold text-ink">
        <span>Production &amp; Installation Schedule</span>
        <span className="rounded-full bg-black/10 px-[0.5em] text-[0.9em]">{rows.length}</span>
      </h2>
      <div className={`grid ${OW_COLS} gap-[0.8em] border-l-[0.35em] border-l-transparent px-[0.6em] pb-[0.3em] text-[1.1em] font-semibold uppercase text-black/45 [&>span]:text-[0.8em]`}>
        <span>Order</span>
        <span>Job</span>
        <span>Customer</span>
        <span>Type</span>
        <span>Status</span>
        <span>Team</span>
        <span>Due / When</span>
      </div>
      <PagedColumn
        items={rows}
        unitEm={2.9}
        tick={tick}
        empty="No production or installation jobs"
        keyOf={(r) => r.id}
        render={(r) => (
          <article className={`grid h-[2.5em] ${OW_COLS} items-center gap-[0.8em] rounded-[0.4em] border-l-[0.35em] bg-white px-[0.6em] text-[1.1em] shadow-sm ring-1 ring-black/10 ${r.when.red ? 'border-l-red-500' : r.o.priority === 'urgent' ? 'border-l-orange-500' : 'border-l-transparent'}`}>
            <span className="font-mono font-bold text-ink">{r.o.order_no}</span>
            <span className="truncate font-semibold text-ink">
              {r.o.priority === 'urgent' && <span className="mr-[0.4em]"><Tag tone="orange">URGENT</Tag></span>}
              {r.o.title}
            </span>
            <span className="truncate text-black/70">{r.o.customer_name ?? '–'}</span>
            <span className="font-semibold text-black/70">{r.kind}</span>
            <span className="truncate">
              <Tag tone={r.status.tone}>{r.status.text}</Tag>
            </span>
            <span className="truncate text-black/70">{r.team || 'Not assigned'}</span>
            <span className={`whitespace-nowrap ${r.when.red ? 'font-bold text-red-600' : 'text-black/80'}`}>{r.when.text}</span>
          </article>
        )}
      />
    </section>
  )
}

// ---------- Workshop ----------

function WorkshopBoard({ feed, now, tick }: { feed: DisplayFeed; now: Date; tick: number }) {
  const b = workshopBoard(feed, now)
  return (
    <>
      <Summary items={b.summary} />
      <div className="flex min-h-0 flex-1 flex-col gap-[0.8em] p-[1.2em]">
        <ProductionTable rows={b.production} now={now} tick={tick} />
        {b.installations && <InstallationTable rows={b.installations} tick={tick} />}
      </div>
    </>
  )
}

const PROD_COLS = 'grid-cols-[9em_minmax(0,2fr)_minmax(0,2fr)_14em_minmax(0,1.2fr)_10em]'

/** Status shown for a job: what the workshop does next, in one tag. */
function productionStatus(o: DisplayOrder, key: string): { text: string; tone: Tone } {
  if (key === 'production_completed') return { text: 'Done today', tone: 'green' }
  if (key === 'ready_for_production') return { text: 'Not started', tone: 'grey' }
  if (key === 'in_production') return { text: 'In production', tone: 'blue' }
  const done = o.steps.filter((s) => s.done_at).length
  const label = o.steps.find((s) => s.key === key)?.label ?? key
  return { text: `${label} · ${Math.min(done + 1, o.steps.length)}/${o.steps.length}`, tone: 'blue' }
}

function ProductionTable({ rows, now, tick }: { rows: ReturnType<typeof workshopBoard>['production']; now: Date; tick: number }) {
  return (
    <section className="flex min-h-0 flex-[3] flex-col rounded-[0.6em] bg-[#e8e8e4] p-[0.7em]">
      <h2 className="mb-[0.4em] flex items-center justify-between border-b-[0.2em] border-blue-500 pb-[0.3em] text-[1.25em] font-bold text-ink">
        <span>Production Schedule</span>
        <span className="rounded-full bg-black/10 px-[0.5em] text-[0.9em]">{rows.length}</span>
      </h2>
      <div className={`grid ${PROD_COLS} gap-[0.8em] border-l-[0.35em] border-l-transparent px-[0.6em] pb-[0.3em] text-[1.1em] font-semibold uppercase text-black/45 [&>span]:text-[0.8em]`}>
        <span>Order</span>
        <span>Job</span>
        <span>Item</span>
        <span>Status</span>
        <span>Team</span>
        <span>Due</span>
      </div>
      <PagedColumn
        items={rows}
        unitEm={2.9}
        tick={tick}
        empty="No production jobs"
        keyOf={(r) => r.order.id}
        render={({ order: o, key }) => {
          const due = dueText(o, now)
          const item = o.items[0]
          const st = productionStatus(o, key)
          const late = !!due.tone && key !== 'production_completed'
          return (
            <div className={`grid h-[2.5em] ${PROD_COLS} items-center gap-[0.8em] rounded-[0.4em] border-l-[0.35em] bg-white px-[0.6em] text-[1.1em] shadow-sm ring-1 ring-black/10 ${late ? 'border-l-red-500' : o.priority === 'urgent' ? 'border-l-orange-500' : 'border-l-transparent'}`}>
              <span className="font-mono font-bold text-ink">{o.order_no}</span>
              <span className="truncate font-semibold text-ink">
                {o.priority === 'urgent' && key !== 'production_completed' && <span className="mr-[0.4em]"><Tag tone="orange">URGENT</Tag></span>}
                {o.title}
              </span>
              <span className="truncate text-black/70">
                {item ? `×${item.quantity} ${[item.product, sizeText(item), item.material].filter(Boolean).join(' · ')}${o.items.length > 1 ? ` (+${o.items.length - 1})` : ''}` : '–'}
              </span>
              <span className="truncate">
                <Tag tone={st.tone}>{st.text}</Tag>
              </span>
              <span className="truncate text-black/70">{names(o, 'production') || 'Not assigned'}</span>
              <span className={`whitespace-nowrap ${late ? 'font-bold text-red-600' : 'text-black/80'}`}>{key === 'production_completed' ? '–' : due.text}</span>
            </div>
          )
        }}
      />
    </section>
  )
}

const INSTALL_TONE: Record<InstallState, Tone> = { late: 'red', today: 'orange', ready: 'blue', waiting: 'grey', done: 'green', unscheduled: 'yellow' }

function InstallationTable({ rows, tick }: { rows: ReturnType<typeof installationSchedule>; tick: number }) {
  return (
    <section className="flex min-h-0 flex-[2] flex-col rounded-[0.6em] bg-[#e8e8e4] p-[0.7em]">
      <h2 className="mb-[0.4em] flex items-center justify-between border-b-[0.2em] border-brand pb-[0.3em] text-[1.25em] font-bold text-ink">
        <span>Installation Schedule</span>
        <span className="rounded-full bg-black/10 px-[0.5em] text-[0.9em]">{rows.length}</span>
      </h2>
      <div className="grid grid-cols-[9em_minmax(0,2fr)_minmax(0,2fr)_12.5em_minmax(0,1.4fr)_11em] gap-[0.8em] px-[0.6em] pb-[0.3em] text-[1.1em] font-semibold uppercase text-black/45 [&>span]:text-[0.8em]">
        <span>Order</span>
        <span>Job</span>
        <span>Site</span>
        <span>When</span>
        <span>Team</span>
        <span>Status</span>
      </div>
      <PagedColumn
        items={rows}
        unitEm={2.9}
        tick={tick}
        empty="No installations in this period"
        keyOf={(r) => r.order.id}
        render={({ order: o, state }) => {
          const at = o.installation?.scheduled_at ? new Date(o.installation.scheduled_at) : null
          return (
            <div className={`grid h-[2.5em] grid-cols-[9em_minmax(0,2fr)_minmax(0,2fr)_12.5em_minmax(0,1.4fr)_11em] items-center gap-[0.8em] rounded-[0.4em] px-[0.6em] text-[1.1em] ${state === 'today' || state === 'late' ? 'bg-black/[0.07]' : 'bg-white shadow-sm ring-1 ring-black/10'}`}>
              <span className="font-mono font-bold text-ink">{o.order_no}</span>
              <span className="truncate font-semibold text-ink">{o.title}</span>
              <span className="truncate text-black/70">{o.installation?.site_name || o.installation?.site_address || '–'}</span>
              <span className="whitespace-nowrap">{at ? at.toLocaleString('en-MY', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–'}</span>
              <span className="truncate text-black/70">{names(o, 'installation') || 'Not assigned'}</span>
              <span>
                <Tag tone={INSTALL_TONE[state]}>{INSTALL_LABELS[state]}</Tag>
                {o.priority === 'urgent' && state !== 'done' && <span className="ml-[0.3em]"><Tag tone="orange">URGENT</Tag></span>}
              </span>
            </div>
          )
        }}
      />
    </section>
  )
}
