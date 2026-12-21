import { useState } from 'react'
import { Button, Card, ErrorBox, Input, PageHeader, Spinner, Toggle } from '../../components/ui'
import { api } from '../../data/api'
import { LOOKUP_LIST_LABELS, type LookupList, type LookupOption } from '../../lib/types'
import { keyFromLabel } from '../../lib/lookups'
import { useAction, useAsync } from '../../lib/useAsync'

/** Which yes/no flag each list carries (migration 0011). Wording is the Owner's, not the system's. */
const FLAG: Partial<Record<LookupList, { attr: string; label: string }>> = {
  deadline_reason: { attr: 'excuses_staff', label: 'Not the staff\'s fault (excuses lateness)' },
  revision_reason: { attr: 'counts_against_staff', label: 'Counts against the designer' },
}

function Row({ o, onDone }: { o: LookupOption; onDone: () => void }) {
  const { busy, error, run } = useAction()
  const flag = FLAG[o.list]
  const save = (patch: Partial<{ active: boolean; attrs: Record<string, unknown> }>) =>
    run(async () => { await api.saveLookup({ list: o.list, key: o.key, label: o.label, sort: o.sort, active: o.active, attrs: o.attrs, ...patch }); onDone() })
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span className={o.active ? '' : 'text-black/40 line-through'}>{o.label}</span>
      <div className="flex items-center gap-3">
        {flag && <Toggle label={flag.label} checked={o.attrs[flag.attr] === true} onChange={(v) => void save({ attrs: { ...o.attrs, [flag.attr]: v } })} />}
        <Button variant="ghost" busy={busy} onClick={() => void save({ active: !o.active })}>{o.active ? 'Retire' : 'Bring back'}</Button>
      </div>
      <ErrorBox error={error} />
    </div>
  )
}

function Group({ list, rows, onDone }: { list: LookupList; rows: LookupOption[]; onDone: () => void }) {
  const [label, setLabel] = useState('')
  const { busy, error, run } = useAction()
  return (
    <Card title={LOOKUP_LIST_LABELS[list]}>
      <div className="divide-y divide-black/5">{rows.map((o) => <Row key={o.key} o={o} onDone={onDone} />)}</div>
      <div className="mt-3 flex gap-2">
        <Input value={label} placeholder="Add an entry" onChange={(e) => setLabel(e.target.value)} />
        <Button busy={busy} disabled={!label.trim()} onClick={() => void run(async () => {
          const key = keyFromLabel(label, rows.map((r) => r.key))
          await api.saveLookup({ list, key, label: label.trim(), sort: rows.length * 10 + 10, active: true, attrs: {} })
          setLabel(''); onDone()
        })}>Add</Button>
      </div>
      <ErrorBox error={error} />
      <p className="mt-2 text-xs text-black/50">Entries are retired, never deleted, so old records keep their wording.</p>
    </Card>
  )
}

export function ListsPage() {
  const { data, loading, reload } = useAsync(() => api.listLookups(), [])
  if (loading || !data) return <Spinner />
  const lists = Object.keys(LOOKUP_LIST_LABELS) as LookupList[]
  return (
    <div className="space-y-4">
      <PageHeader title="Lists" subtitle="Reasons, causes and categories used when recording work" />
      {lists.map((l) => <Group key={l} list={l} rows={data.filter((o) => o.list === l).sort((a, b) => a.sort - b.sort)} onDone={() => void reload()} />)}
    </div>
  )
}
