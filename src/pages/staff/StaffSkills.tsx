// Staff Management Stage C1: Skill Matrix 0-5. The Owner assesses and edits the skill list; staff see their own matrix.
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox } from '@/components/app'
import { api } from '../../data/api'
import { formatDate } from '../../lib/format'
import { COMPETENCY_LEVELS, departmentOf, LEVELS, SKILL_DEPARTMENTS, skillMatrix, type SkillDepartment, type SkillRow } from '../../lib/competency'
import type { Role } from '../../lib/permissions'
import { useAction, useAsync } from '../../lib/useAsync'

const levelTone = (n: number) => (n >= 4 ? 'green' : n >= 3 ? 'yellow' : n >= 1 ? 'zinc' : 'red')
const dateText = (d: string) => formatDate(`${d}T00:00:00+08:00`)

export function SkillMatrixCard({ userId, isOwner, role }: { userId: string; isOwner: boolean; role: Role }) {
  const defs = useAsync(() => api.listSkillDefs(), [])
  const assessments = useAsync(() => api.listSkillAssessments(userId), [userId])
  const [open, setOpen] = useState<string | null>(null)
  const [manage, setManage] = useState(false)
  const rows = skillMatrix(defs.data ?? [], assessments.data ?? [], departmentOf(role))
  const reload = () => {
    void assessments.reload()
    void defs.reload()
  }
  return (
    <Card><CardHeader><CardTitle>Skill matrix</CardTitle><CardAction>{isOwner && <Button variant="link" size="inline" type="button" className="text-sm" onClick={() => setManage(!manage)}>{manage ? 'Close skill list' : 'Edit skill list'}</Button>}</CardAction></CardHeader><CardContent>
      <ErrorBox error={defs.error ?? assessments.error} />
      {manage && isOwner && <SkillList onChange={reload} />}
      <p className="mb-2 text-xs text-foreground/50">
        {Object.entries(COMPETENCY_LEVELS).map(([n, l]) => `${n} ${l}`).join(' · ')}. Assessed by the Owner. A skill that has not been assessed shows “Not assessed”, which is not the same as level 0.
      </p>
      {!rows.length ? <Empty><EmptyDescription>No skills apply to this person yet.</EmptyDescription></Empty> : (
        <div className="divide-y divide-foreground/5 text-sm">
          {rows.map((r) => (
            <div key={r.skill.id} className="py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-medium">{r.skill.name}</span>
                  {!r.skill.active && <span className="ml-2 text-xs text-foreground/40">(retired)</span>}
                  {r.current?.source === 'migrated' && <span className="ml-2 text-xs text-foreground/40">(from the old 3-level list)</span>}
                </div>
                <div className="flex items-center gap-2">
                  {r.current ? (
                    <>
                      <Badge variant={levelTone(r.current.level)}>{r.current.level} · {COMPETENCY_LEVELS[r.current.level]}</Badge>
                      {r.current.target_level != null && <span className="text-xs text-foreground/60">target {r.current.target_level}</span>}
                      {r.gap != null && <Badge variant="yellow">needs +{r.gap}</Badge>}
                    </>
                  ) : <span className="text-xs text-foreground/50">Not assessed</span>}
                  <Button variant="link" size="inline" type="button" className="text-xs" onClick={() => setOpen(open === r.skill.id ? null : r.skill.id)}>{open === r.skill.id ? 'close' : isOwner ? 'assess / history' : 'details'}</Button>
                </div>
              </div>
              {r.current && <div className="mt-0.5 text-xs text-foreground/50">Assessed {dateText(r.current.assessed_on)}{r.current.assessed_by_name ? ` by ${r.current.assessed_by_name}` : ''}</div>}
              {open === r.skill.id && <SkillDetail row={r} userId={userId} isOwner={isOwner && r.skill.active} onSaved={() => { setOpen(null); reload() }} />}
            </div>
          ))}
        </div>
      )}
    </CardContent></Card>
  )
}

function SkillDetail({ row, userId, isOwner, onSaved }: { row: SkillRow; userId: string; isOwner: boolean; onSaved: () => void }) {
  const cur = row.current
  const [f, setF] = useState({ level: String(cur?.level ?? 0), target: cur?.target_level != null ? String(cur.target_level) : '', evidence: '', training: cur?.training_needed ?? '' })
  const act = useAction()
  return (
    <div className="mt-2 space-y-3 rounded-xl bg-foreground/[0.03] p-3">
      {cur?.evidence && <div className="text-xs"><b>Evidence:</b> {cur.evidence}</div>}
      {cur?.training_needed && <div className="text-xs"><b>Training needed:</b> {cur.training_needed}</div>}
      {isOwner && (
        <div className="space-y-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Current level">
              <NativeSelect value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}>{LEVELS.map((n) => <option key={n} value={n}>{n} · {COMPETENCY_LEVELS[n]}</option>)}</NativeSelect>
            </Field>
            <Field label="Target level">
              <NativeSelect value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })}><option value="">No target</option>{LEVELS.map((n) => <option key={n} value={n}>{n} · {COMPETENCY_LEVELS[n]}</option>)}</NativeSelect>
            </Field>
          </div>
          <Field label="Evidence" hint="What you saw: a job done, a test, a certificate"><Textarea value={f.evidence} onChange={(e) => setF({ ...f, evidence: e.target.value })} /></Field>
          <Field label="Training needed"><Input value={f.training} onChange={(e) => setF({ ...f, training: e.target.value })} /></Field>
          <div className="flex items-center gap-3">
            <Button variant="dark" busy={act.busy} onClick={() => void act.run(() => api.assessSkill({ user_id: userId, skill_id: row.skill.id, level: Number(f.level), target_level: f.target === '' ? null : Number(f.target), evidence: f.evidence, training_needed: f.training })).then((ok) => { if (ok) onSaved() })}>Save assessment</Button>
            <ErrorBox error={act.error} />
          </div>
        </div>
      )}
      <div>
        <div className="text-xs font-semibold uppercase text-foreground/50">History</div>
        {!row.history.length ? <div className="text-xs text-foreground/50">No assessments yet.</div> : (
          <ul className="mt-1 space-y-0.5 text-xs">
            {row.history.map((h) => <li key={h.id}>{dateText(h.assessed_on)}: level {h.level}{h.target_level != null ? ` (target ${h.target_level})` : ''}{h.assessed_by_name ? `, ${h.assessed_by_name}` : ''}{h.evidence ? ` — ${h.evidence}` : ''}</li>)}
          </ul>
        )}
      </div>
    </div>
  )
}

/** Owner only: add, rename, move and retire skills. A retired skill keeps every earlier assessment. */
function SkillList({ onChange }: { onChange: () => void }) {
  const { data, reload } = useAsync(() => api.listSkillDefs(), [])
  const [n, setN] = useState({ name: '', department: 'production' as SkillDepartment })
  const [rename, setRename] = useState<{ id: string; name: string } | null>(null)
  const act = useAction()
  const done = () => { void reload(); onChange() }
  return (
    <div className="mb-4 space-y-3 rounded-xl border border-foreground/10 p-3">
      <div className="text-sm font-semibold">Skill list</div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-40 flex-1"><Input placeholder="New skill name" value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} /></div>
        <NativeSelect className="w-auto" value={n.department} onChange={(e) => setN({ ...n, department: e.target.value as SkillDepartment })}>
          {Object.entries(SKILL_DEPARTMENTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </NativeSelect>
        <Button variant="dark" disabled={!n.name.trim()} busy={act.busy} onClick={() => void act.run(() => api.saveSkillDef({ department: n.department, name: n.name })).then((ok) => { if (ok) { setN({ ...n, name: '' }); done() } })}>Add skill</Button>
      </div>
      <ErrorBox error={act.error} />
      {(Object.keys(SKILL_DEPARTMENTS) as SkillDepartment[]).map((dept) => {
        const list = (data ?? []).filter((d) => d.department === dept)
        if (!list.length) return null
        return (
          <div key={dept}>
            <div className="text-xs font-semibold uppercase text-foreground/50">{SKILL_DEPARTMENTS[dept]}</div>
            <div className="divide-y divide-foreground/5 text-sm">
              {list.map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-2 py-1">
                  {rename?.id === d.id ? (
                    <Input className="flex-1" value={rename.name} onChange={(e) => setRename({ id: d.id, name: e.target.value })} />
                  ) : <span className={d.active ? '' : 'text-foreground/40 line-through'}>{d.name}</span>}
                  <span className="flex items-center gap-3 text-xs">
                    {rename?.id === d.id ? (
                      <Button variant="link" size="inline" type="button" onClick={() => void act.run(() => api.saveSkillDef({ id: d.id, department: d.department, name: rename.name })).then((ok) => { if (ok) { setRename(null); done() } })}>Save</Button>
                    ) : <Button variant="link" size="inline" type="button" onClick={() => setRename({ id: d.id, name: d.name })}>Rename</Button>}
                    <Button variant="link" size="inline" type="button" onClick={() => void act.run(() => api.saveSkillDef({ id: d.id, department: d.department, name: d.name, active: !d.active })).then((ok) => { if (ok) done() })}>{d.active ? 'Retire' : 'Bring back'}</Button>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
