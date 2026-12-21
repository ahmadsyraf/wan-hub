import { useState } from 'react'
import { Avatar } from '../../components/Avatar'
import { isIdLogin, loginLabel } from '../../lib/loginId'
import { DatePicker } from '../../components/DatePicker'
import { Link, NavLink, Outlet, useHref } from 'react-router-dom'
import { useAuth, useMe } from '../../auth/AuthContext'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox, Loading, PageHeader } from '@/components/app'
import { api } from '../../data/api'
import { formatDateTime } from '../../lib/format'
import { LEVELS, levelRank, MODULE_INFO, MODULES, ROLE_LABELS, ROLES, roleCap, type Level, type Module, type Role } from '../../lib/permissions'
import type { DisplayDevice, DisplaySettings, NewUserInput, ProductionStep, Profile } from '../../lib/types'
import { OFFICE_SECTIONS, WORKSHOP_SECTION_OPTIONS } from '../../lib/displayMapping'
import { useAction, useAsync } from '../../lib/useAsync'
import { LOAD_LABELS, type LoadKind, type ScheduleSettings } from '../../lib/schedule'
import { scheduleSettings } from '../../components/ScheduleDateTime'

export function SettingsLayout() {
  const tabs = [
    { to: '/settings/users', label: 'Users' },
    { to: '/settings/permissions', label: 'Permissions' },
    { to: '/settings/displays', label: 'Displays' },
    { to: '/settings/schedule', label: 'Schedule' },
    { to: '/settings/lists', label: 'Lists' },
    { to: '/settings/audit', label: 'Audit log' },
  ]
  return (
    <div>
      <PageHeader title="Settings" subtitle="Owner only" />
      <div className="mb-4 flex gap-2 overflow-x-auto">
        {tabs.map((t) => (
          <NavLink key={t.to} to={t.to} className={({ isActive }) => `whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-medium ${isActive ? 'bg-ink text-white dark:bg-foreground dark:text-background' : 'bg-card text-foreground/70'}`}>
            {t.label}
          </NavLink>
        ))}
      </div>
      <Outlet />
    </div>
  )
}

const blankUser = (): NewUserInput => ({ email: '', password: '', full_name: '', phone: '', role: 'production', department: 'Production & Installation', job_title: 'Production Technician' })

function ResetPassword({ userId }: { userId: string }) {
  const [pw, setPw] = useState('')
  const [done, setDone] = useState(false)
  const act = useAction()
  return (
    <div className="rounded-xl border border-foreground/10 p-3">
      <Field label="Set a new password" hint="At least 8 characters. Give it to the staff member; they can change it in My Profile.">
        <div className="flex gap-2">
          <Input value={pw} onChange={(e) => { setPw(e.target.value); setDone(false) }} />
          <Button type="button" variant="outline" busy={act.busy} disabled={pw.length < 8} onClick={() => void act.run(() => api.setUserPassword(userId, pw)).then((ok) => ok && (setDone(true), setPw('')))}>Set</Button>
        </div>
      </Field>
      {done && <p className="mt-1 text-sm text-green-700">New password saved.</p>}
      <ErrorBox error={act.error} />
    </div>
  )
}

export function UsersPage() {
  const me = useMe()
  const { data, error, loading, reload } = useAsync(() => api.listProfiles(), [])
  const [adding, setAdding] = useState<NewUserInput | null>(null)
  const [editing, setEditing] = useState<Profile | null>(null)
  const act = useAction()

  return (
    <div className="space-y-4">
      <div className="flex justify-between">
        <p className="text-sm text-foreground/60">One account per employee. Department, job title and access role are separate.</p>
        <Button onClick={() => setAdding(blankUser())}>+ Add user</Button>
      </div>
      <ErrorBox error={error} />
      <Card><CardContent>
        {loading ? <Loading /> : (
          <div className="divide-y divide-foreground/5">
            {(data ?? []).map((u) => (
              <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar userId={u.id} name={u.full_name} />
                  <div className="min-w-0">
                  <div className="flex items-center gap-2 font-semibold">
                    {u.full_name} {!u.active && <Badge variant="red">Deactivated</Badge>}
                  </div>
                  <div className="text-xs text-foreground/60">{isIdLogin(u.email) ? 'ID' : 'Email'}: {loginLabel(u.email)} · {u.department} · {u.job_title}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="yellow">{ROLE_LABELS[u.role]}</Badge>
                  <Button variant="ghost" className="min-h-8 px-2 text-xs" onClick={() => setEditing(u)}>Edit</Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent></Card>

      <Dialog open={!!adding} onOpenChange={(o) => { if (!o) setAdding(null) }}><DialogContent><DialogHeader><DialogTitle>Add user</DialogTitle></DialogHeader>
        {adding && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void act.run(async () => { await api.createUser(adding); setAdding(null); void reload() }) }}>
            <Field label="Full name *"><Input required value={adding.full_name} onChange={(e) => setAdding({ ...adding, full_name: e.target.value })} /></Field>
            <Field label="Login ID or email *" hint="A simple ID such as “ali” is enough; staff sign in with it. No email needed."><Input required autoCapitalize="none" spellCheck={false} placeholder="e.g. ali" value={adding.email} onChange={(e) => setAdding({ ...adding, email: e.target.value })} /></Field>
            <Field label="Temporary password *" hint="At least 8 characters. Ask them to change it after first sign-in."><Input required minLength={8} value={adding.password} onChange={(e) => setAdding({ ...adding, password: e.target.value })} /></Field>
            <Field label="Phone"><Input type="tel" value={adding.phone} onChange={(e) => setAdding({ ...adding, phone: e.target.value })} /></Field>
            <ProfileFields p={adding} onChange={(x) => setAdding({ ...adding, ...x })} />
            <ErrorBox error={act.error} />
            <Button busy={act.busy}>Create account</Button>
          </form>
        )}
      </DialogContent></Dialog>

      <Dialog open={!!editing} onOpenChange={(o) => { if (!o) setEditing(null) }}><DialogContent><DialogHeader><DialogTitle>Edit user</DialogTitle></DialogHeader>
        {editing && (
          <div className="space-y-3">
            <div className="text-sm text-foreground/60">{isIdLogin(editing.email) ? 'Login ID' : 'Email'}: <b>{loginLabel(editing.email)}</b></div>
            <Field label="Full name"><Input value={editing.full_name} onChange={(e) => setEditing({ ...editing, full_name: e.target.value })} /></Field>
            <Field label="Phone"><Input type="tel" value={editing.phone} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} /></Field>
            <ProfileFields p={editing} onChange={(x) => setEditing({ ...editing, ...x })} lockRole={editing.id === me.profile.id} />
            <ResetPassword userId={editing.id} />
            <Label className="min-h-11 gap-3 font-normal"><Switch checked={editing.active} onCheckedChange={(v) => setEditing({ ...editing, active: v })} disabled={editing.id === me.profile.id} />Active (can sign in)</Label>
            <ErrorBox error={act.error} />
            <Button busy={act.busy} onClick={() =>
                void act.run(async () => {
                  const { id, email: _e, ...patch } = editing
                  void _e
                  await api.updateProfile(id, patch)
                  setEditing(null)
                  void reload()
                })
              }>
              Save
            </Button>
          </div>
        )}
      </DialogContent></Dialog>
    </div>
  )
}

function ProfileFields({ p, onChange, lockRole }: { p: { role: Role; department: string; job_title: string }; onChange: (x: Partial<{ role: Role; department: string; job_title: string }>) => void; lockRole?: boolean }) {
  return (
    <>
      <Field label="Access role" hint="Decides default permissions. Can be fine-tuned per user in Permissions.">
        <NativeSelect value={p.role} disabled={lockRole} onChange={(e) => onChange({ role: e.target.value as Role })}>
          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </NativeSelect>
      </Field>
      <Field label="Department"><Input value={p.department} onChange={(e) => onChange({ department: e.target.value })} /></Field>
      <Field label="Job title"><Input value={p.job_title} onChange={(e) => onChange({ job_title: e.target.value })} /></Field>
    </>
  )
}

function LevelSelect({ module, role, value, onChange, inheritLabel }: { module: Module; role: Role; value: Level | ''; onChange: (l: Level | '') => void; inheritLabel?: string }) {
  const cap = levelRank(roleCap(role, module))
  const opts = LEVELS.filter((l) => MODULE_INFO[module].options[l] && levelRank(l) <= cap)
  return (
    <NativeSelect className="min-w-40 py-1.5 text-sm" value={value} onChange={(e) => onChange(e.target.value as Level | '')}>
      {inheritLabel !== undefined && <option value="">{inheritLabel}</option>}
      {opts.map((l) => <option key={l} value={l}>{MODULE_INFO[module].options[l]}</option>)}
    </NativeSelect>
  )
}

export function PermissionsPage() {
  const { refresh } = useAuth()
  const roles = ROLES.filter((r) => r !== 'owner')
  const rp = useAsync(() => api.listRolePermissions(), [])
  const up = useAsync(() => api.listUserPermissions(), [])
  const users = useAsync(() => api.listProfiles(), [])
  const [userId, setUserId] = useState('')
  const act = useAction()
  const user = users.data?.find((u) => u.id === userId)

  const roleLevel = (role: Role, m: Module) => rp.data?.find((x) => x.role === role && x.module === m)?.level ?? 'none'
  const save = (f: () => Promise<void>) => void act.run(async () => { await f(); await Promise.all([rp.reload(), up.reload()]); await refresh() })

  if (rp.loading || users.loading) return <Loading />
  return (
    <div className="space-y-4">
      <Card><CardHeader><CardTitle>Default access by role (draft)</CardTitle></CardHeader><CardContent>
        <p className="mb-3 text-xs text-foreground/60">
          Starting values are the draft matrix from the master prompt. Owner always has full access. Some options are locked by confirmed rules: Material Cost and Finance are Owner only, Production never sees prices or payment, only Admin can be given a discount allowance.
        </p>
        <ErrorBox error={act.error ?? rp.error} />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-foreground/50">
                <th className="py-2 pr-3">Module</th>
                {roles.map((r) => <th key={r} className="py-2 pr-3">{ROLE_LABELS[r]}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-foreground/5">
              {MODULES.map((m) => (
                <tr key={m}>
                  <td className="py-2 pr-3 font-medium">
                    {MODULE_INFO[m].label}
                    {MODULE_INFO[m].phase > 1 && <span className="ml-1 text-xs text-foreground/40">(Phase {MODULE_INFO[m].phase})</span>}
                  </td>
                  {roles.map((r) => (
                    <td key={r} className="py-1.5 pr-3">
                      <LevelSelect module={m} role={r} value={roleLevel(r, m)} onChange={(l) => l && save(() => api.setRolePermission(r, m, l))} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent></Card>

      <Card><CardHeader><CardTitle>Per-user changes</CardTitle></CardHeader><CardContent>
        <Field label="Staff member">
          <NativeSelect value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">Choose…</option>
            {(users.data ?? []).filter((u) => u.role !== 'owner').map((u) => <option key={u.id} value={u.id}>{u.full_name} ({ROLE_LABELS[u.role]})</option>)}
          </NativeSelect>
        </Field>
        {user && (
          <table className="mt-3 w-full text-sm">
            <tbody className="divide-y divide-foreground/5">
              {MODULES.map((m) => {
                const o = up.data?.find((x) => x.user_id === user.id && x.module === m)?.level ?? ''
                const def = roleLevel(user.role, m)
                return (
                  <tr key={m}>
                    <td className="py-2 pr-3 font-medium">{MODULE_INFO[m].label}</td>
                    <td className="py-1.5">
                      <LevelSelect module={m} role={user.role} value={o} inheritLabel={`Role default: ${MODULE_INFO[m].options[def] ?? def}`} onChange={(l) => save(() => api.setUserPermission(user.id, m, l || null))} />
                    </td>
                    <td className="pl-2">{o && <Badge variant="yellow">Custom</Badge>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </CardContent></Card>
    </div>
  )
}

export function AuditPage() {
  const { data, error, loading } = useAsync(() => api.listAudit(300), [])
  const [open, setOpen] = useState<string | null>(null)
  if (loading) return <Loading />
  return (
    <Card><CardHeader><CardTitle>Audit log</CardTitle><CardAction>{<span className="text-xs text-foreground/50">Insert only · cannot be edited</span>}</CardAction></CardHeader><CardContent>
      <ErrorBox error={error} />
      {!data?.length ? <Empty><EmptyDescription>No changes recorded yet. Changes to orders, prices, users and permissions appear here.</EmptyDescription></Empty> : (
        <div className="divide-y divide-foreground/5 text-sm">
          {data.map((a) => (
            <div key={a.id} className="py-2">
              <button className="flex w-full flex-wrap items-center justify-between gap-2 text-left" onClick={() => setOpen(open === a.id ? null : a.id)}>
                <span>
                  <b>{a.actor_name}</b> · {a.action.toLowerCase()} · <span className="font-mono text-xs">{a.table_name}</span>
                </span>
                <span className="text-xs text-foreground/50">{formatDateTime(a.created_at)}</span>
              </button>
              {open === a.id && (
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <pre className="max-h-64 overflow-auto rounded-lg bg-foreground/5 p-2 text-[11px]">Before: {JSON.stringify(a.before, null, 2)}</pre>
                  <pre className="max-h-64 overflow-auto rounded-lg bg-foreground/5 p-2 text-[11px]">After: {JSON.stringify(a.after, null, 2)}</pre>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </CardContent></Card>
  )
}

// ---------- Digital Job Board: Display Management (Owner) ----------

export function DisplaysPage() {
  const settings = useAsync(() => api.listDisplaySettings(), [], false)
  const devices = useAsync(() => api.listDisplayDevices(), [], false)
  if (settings.loading) return <Loading />
  return (
    <div className="space-y-4">
      <p className="text-sm text-foreground/60">
        TV screens show live order data with read-only access. Each TV is paired once with a code and can be revoked at any time. Prices, payments and phone numbers are never sent to a TV.
      </p>
      <ErrorBox error={settings.error ?? devices.error} />
      {(settings.data ?? []).map((s) => (
        <DisplayCard key={s.display} s={s} devices={(devices.data ?? []).filter((d) => d.display === s.display)} onChange={() => { void settings.reload(); void devices.reload() }} />
      ))}
      <ProductionStepsSettings />
    </div>
  )
}

function DisplayCard({ s, devices, onChange }: { s: DisplaySettings; devices: DisplayDevice[]; onChange: () => void }) {
  const [f, setF] = useState(s)
  const [newName, setNewName] = useState('')
  const [code, setCode] = useState<{ code: string; name: string } | null>(null)
  const act = useAction()
  const tvHref = useHref(`/display/${s.display}`)
  const sections = s.display === 'office' ? OFFICE_SECTIONS : WORKSHOP_SECTION_OPTIONS
  const dirty = JSON.stringify(f) !== JSON.stringify(s)
  const title = s.display === 'office' ? 'Office Display' : 'Workshop Display'

  return (
    <Card><CardHeader><CardTitle>{title}</CardTitle><CardAction>{<Link className="rounded-xl bg-brand px-3 py-2 text-sm font-semibold" to={`/display/${s.display}?preview=1`}>Preview</Link>}</CardAction></CardHeader><CardContent>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label className="min-h-11 gap-3 font-normal"><Switch checked={f.enabled} onCheckedChange={(v) => setF({ ...f, enabled: v })} />Display enabled</Label>
          <div className="text-xs font-semibold uppercase text-foreground/50">Visible sections</div>
          {sections.map((x) => (
            <Label key={x.key} className="min-h-11 gap-3 font-normal"><Switch checked={f.sections.includes(x.key)} onCheckedChange={(v) => setF({ ...f, sections: v ? [...f.sections, x.key] : f.sections.filter((k) => k !== x.key) })} />{x.label}</Label>
          ))}
        </div>
        <div className="space-y-3">
          <Field label="Page rotation (seconds)" hint="When a column has more jobs than fit, pages change this often">
            <Input type="number" min={5} max={120} value={f.rotation_seconds} onChange={(e) => setF({ ...f, rotation_seconds: Number(e.target.value) })} />
          </Field>
          <Label className="min-h-11 gap-3 font-normal"><Switch checked={f.show_completed} onCheckedChange={(v) => setF({ ...f, show_completed: v })} />Keep completed jobs on screen until end of day</Label>
          <Label className="min-h-11 gap-3 font-normal"><Switch checked={f.show_customer_name} onCheckedChange={(v) => setF({ ...f, show_customer_name: v })} />Show customer / company name</Label>
          {s.display === 'workshop' && (
            <Field label="Installation days ahead">
              <Input type="number" min={1} max={60} value={f.install_days} onChange={(e) => setF({ ...f, install_days: Number(e.target.value) })} />
            </Field>
          )}
          {dirty && <Button busy={act.busy} onClick={() => void act.run(async () => { await api.saveDisplaySettings(f); onChange() })}>Save settings</Button>}
        </div>
      </div>

      <div className="mt-5 border-t pt-4">
        <div className="mb-2 text-sm font-semibold">Paired screens</div>
        {devices.length === 0 ? <Empty><EmptyDescription>No screens yet.</EmptyDescription></Empty> : (
          <ul className="divide-y divide-foreground/5 text-sm">
            {devices.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <div className="font-semibold">{d.name}</div>
                  <div className="text-xs text-foreground/60">
                    {d.revoked_at ? `Revoked ${formatDateTime(d.revoked_at)}` : d.paired_at ? `Paired ${formatDateTime(d.paired_at)} · last seen ${formatDateTime(d.last_seen_at)}` : `Waiting for pairing until ${formatDateTime(d.pairing_expires_at)}`}
                  </div>
                </div>
                {d.revoked_at ? <Badge variant="red">Revoked</Badge> : (
                  <Button variant="outline" className="min-h-9 px-3 text-xs text-red-600" busy={act.busy} onClick={() => void act.run(async () => { await api.revokeDisplayDevice(d.id); onChange() })}>Revoke</Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void act.run(async () => { const c = await api.createDisplayPairing(s.display, newName); setCode({ code: c, name: newName }); setNewName(''); onChange() }) }}>
          <div className="min-w-48 flex-1"><Field label="New screen name"><Input value={newName} placeholder={s.display === 'office' ? 'Office TV' : 'Workshop TV'} onChange={(e) => setNewName(e.target.value)} /></Field></div>
          <Button disabled={!newName.trim()} busy={act.busy}>Add screen</Button>
        </form>
        <div className="mt-2"><ErrorBox error={act.error} /></div>
      </div>

      <Dialog open={!!code} onOpenChange={(o) => { if (!o) setCode(null) }}><DialogContent><DialogHeader><DialogTitle>{`Pair “${code?.name ?? ''}”`}</DialogTitle></DialogHeader>
        {code && (
          <div className="space-y-3 text-sm">
            <p>On the TV browser, open this address:</p>
            <div className="break-all rounded-xl bg-foreground/5 p-3 font-mono">{tvHref.startsWith('#') ? window.location.origin + window.location.pathname + tvHref : window.location.origin + tvHref}</div>
            <p>Then type this code within 10 minutes:</p>
            <div className="text-center font-mono text-5xl font-bold tracking-[0.3em]">{code.code}</div>
            <p className="text-xs text-foreground/50">The code works once. After pairing, the TV stays connected until you revoke it.</p>
          </div>
        )}
      </DialogContent></Dialog>
    </CardContent></Card>
  )
}

function ProductionStepsSettings() {
  const { data, error, reload } = useAsync(() => api.listProductionSteps(), [], false)
  const [rows, setRows] = useState<ProductionStep[] | null>(null)
  const [label, setLabel] = useState('')
  const act = useAction()
  const list = rows ?? data ?? []
  const set = (k: string, patch: Partial<ProductionStep>) => setRows(list.map((r) => (r.key === k ? { ...r, ...patch } : r)))
  return (
    <Card><CardHeader><CardTitle>Production steps</CardTitle><CardAction>{<span className="text-xs text-foreground/50">Shown as the current step on the Workshop TV</span>}</CardAction></CardHeader><CardContent>
      <ErrorBox error={error ?? act.error} />
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs uppercase text-foreground/50"><th className="py-1">Label</th><th className="w-24">Order</th><th className="w-24">Active</th><th className="w-20" /></tr></thead>
        <tbody className="divide-y divide-foreground/5">
          {list.map((r) => {
            const orig = data?.find((d) => d.key === r.key)
            const changed = JSON.stringify(orig) !== JSON.stringify(r)
            return (
              <tr key={r.key}>
                <td className="py-1.5 pr-2"><Input value={r.label} onChange={(e) => set(r.key, { label: e.target.value })} /></td>
                <td className="pr-2"><Input type="number" value={r.sort} onChange={(e) => set(r.key, { sort: Number(e.target.value) })} /></td>
                <td><input type="checkbox" className="h-5 w-5 accent-ink" checked={r.active} onChange={(e) => set(r.key, { active: e.target.checked })} aria-label={`${r.label} active`} /></td>
                <td>{changed && <Button className="min-h-9 px-3 text-xs" busy={act.busy} onClick={() => void act.run(async () => { await api.saveProductionStep(r); setRows(null); await reload() })}>Save</Button>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <form className="mt-3 flex items-end gap-2" onSubmit={(e) => {
        e.preventDefault()
        const key = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 's_$1')
        void act.run(async () => { await api.saveProductionStep({ key, label: label.trim(), sort: Math.max(0, ...list.map((r) => r.sort)) + 10, active: true }); setLabel(''); setRows(null); await reload() })
      }}>
        <div className="flex-1"><Field label="New step"><Input value={label} placeholder="e.g. Lamination" onChange={(e) => setLabel(e.target.value)} /></Field></div>
        <Button disabled={!label.trim()} busy={act.busy}>Add step</Button>
      </form>
    </CardContent></Card>
  )
}

export function SchedulePage() {
  const { data, error, loading, reload } = useAsync(() => api.getScheduleSettings(), [], false)
  const [f, setF] = useState<ScheduleSettings | null>(null)
  const [holiday, setHoliday] = useState('')
  const act = useAction()
  const cur = f ?? data
  if (loading || !cur) return error ? <ErrorBox error={error} /> : <Loading />
  const changed = JSON.stringify(cur) !== JSON.stringify(data)
  const num = (k: keyof ScheduleSettings, v: string) => setF({ ...cur, [k]: Number(v) })
  const save = (next: ScheduleSettings) =>
    act.run(async () => {
      await api.saveScheduleSettings(next)
      scheduleSettings(true)
      setF(null)
      await reload()
    })
  const kinds: { k: LoadKind; what: string }[] = [
    { k: 'printing', what: 'Open orders due that day with a Printing step not done yet' },
    { k: 'operating', what: 'Open orders due that day with any other step not done yet (Cutting, Finishing, Fabrication, Quality Control…)' },
    { k: 'installation', what: 'Installations scheduled that day' },
  ]
  return (
    <div className="space-y-4">
      <p className="text-sm text-foreground/60">
        Date pickers for Deadline and Installation show each day in green (free), yellow (busy) or red (full). Colours are a warning only: staff can still choose a busy day. Working hours: 9am to 6pm, break 1pm to 2pm, Saturday 9am to 1pm, Friday closed.
      </p>
      <ErrorBox error={act.error} />
      <Card><CardHeader><CardTitle>Busy-day colours</CardTitle></CardHeader><CardContent>
        <div className="space-y-3">
          {kinds.map(({ k, what }) => (
            <div key={k} className="grid items-end gap-3 sm:grid-cols-[1fr_8rem_8rem]">
              <div>
                <div className="font-semibold">{LOAD_LABELS[k]}</div>
                <div className="text-xs text-foreground/55">{what}</div>
              </div>
              <Field label="Yellow from"><Input type="number" min={1} value={cur[`${k}_yellow`]} onChange={(e) => num(`${k}_yellow`, e.target.value)} /></Field>
              <Field label="Red from"><Input type="number" min={2} value={cur[`${k}_red`]} onChange={(e) => num(`${k}_red`, e.target.value)} /></Field>
            </div>
          ))}
        </div>
        {changed && (
          <div className="mt-3 flex gap-2">
            <Button busy={act.busy} onClick={() => void save(cur)}>Save</Button>
            <Button variant="ghost" onClick={() => setF(null)}>Cancel</Button>
          </div>
        )}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Public holidays and closed days</CardTitle><CardAction>{<span className="text-xs text-foreground/50">Shown as closed in the calendar</span>}</CardAction></CardHeader><CardContent>
        {data!.closed_dates.length === 0 ? (
          <p className="text-sm text-foreground/50">No closed days added yet.</p>
        ) : (
          <ul className="divide-y divide-foreground/5 text-sm">
            {data!.closed_dates.map((d) => (
              <li key={d} className="flex items-center justify-between py-1.5">
                <span>{new Date(`${d}T00:00:00Z`).toLocaleDateString('en-MY', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</span>
                <Button variant="ghost" className="min-h-9 px-3 text-xs" busy={act.busy} onClick={() => void save({ ...data!, closed_dates: data!.closed_dates.filter((x) => x !== d) })}>Remove</Button>
              </li>
            ))}
          </ul>
        )}
        <form className="mt-3 flex items-end gap-2" onSubmit={(e) => {
          e.preventDefault()
          void save({ ...data!, closed_dates: [...data!.closed_dates, holiday] }).then((ok) => ok && setHoliday(''))
        }}>
          <div className="flex-1"><Field label="Add closed day"><DatePicker value={holiday} placeholder="Choose the holiday" onChange={setHoliday} /></Field></div>
          <Button disabled={!holiday} busy={act.busy}>Add</Button>
        </form>
      </CardContent></Card>
    </div>
  )
}
