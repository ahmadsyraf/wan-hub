// Staff Management Stage C1: employee documents. The Owner adds and withdraws; staff see only what the Owner allows.
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox } from '@/components/app'
import { api } from '../../data/api'
import { formatDate } from '../../lib/format'
import { DOCUMENT_CATEGORIES, DOCUMENT_TYPES, documentProblem, fileSizeText, type DocumentCategory, type StaffDocument } from '../../lib/competency'
import { useAction, useAsync } from '../../lib/useAsync'

export function DocumentsCard({ userId, isOwner }: { userId: string; isOwner: boolean }) {
  const { data, reload, error } = useAsync(() => api.listDocuments(userId), [userId])
  const [f, setF] = useState({ category: 'contract' as DocumentCategory, title: '', employee_can_view: false })
  const [file, setFile] = useState<File | null>(null)
  const [drop, setDrop] = useState<{ id: string; reason: string } | null>(null)
  const act = useAction()
  const problem = file ? documentProblem(file) : null
  if (!isOwner && !data?.length) return null
  const open = (id: string) =>
    act.run(async () => {
      const url = await api.documentUrl(id)
      window.open(url, '_blank', 'noopener')
    })
  return (
    <Card><CardHeader><CardTitle>Documents</CardTitle></CardHeader><CardContent>
      <ErrorBox error={error} />
      {!data?.length ? <Empty><EmptyDescription>No documents.</EmptyDescription></Empty> : (
        <div className="divide-y divide-foreground/5 text-sm">
          {data.map((d: StaffDocument) => (
            <div key={d.id} className="py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className={`font-medium ${d.voided_at ? 'text-foreground/40 line-through' : ''}`}>{d.title}</span>
                  <span className="ml-2 text-xs text-foreground/50">{DOCUMENT_CATEGORIES[d.category]} · {fileSizeText(d.size_bytes)} · {formatDate(d.created_at)}</span>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  {d.voided_at ? <Badge variant="red">Withdrawn</Badge> : isOwner && <Badge variant={d.employee_can_view ? 'green' : 'zinc'}>{d.employee_can_view ? 'Employee can view' : 'Owner only'}</Badge>}
                  <Button variant="link" size="inline" type="button" onClick={() => void open(d.id)}>Open</Button>
                  {isOwner && !d.voided_at && (
                    <>
                      <Button variant="link" size="inline" type="button" onClick={() => void act.run(() => api.setDocumentVisibility(d.id, !d.employee_can_view)).then(() => reload())}>{d.employee_can_view ? 'hide from employee' : 'show to employee'}</Button>
                      <Button variant="link" size="inline" type="button" onClick={() => setDrop({ id: d.id, reason: '' })}>Withdraw</Button>
                    </>
                  )}
                </div>
              </div>
              {d.void_reason && <div className="mt-0.5 text-xs text-foreground/50">Withdrawn: {d.void_reason}</div>}
              {drop?.id === d.id && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <div className="min-w-48 flex-1"><Input placeholder="Reason (the file is kept)" value={drop.reason} onChange={(e) => setDrop({ id: d.id, reason: e.target.value })} /></div>
                  <Button variant="dark" disabled={!drop.reason.trim()} busy={act.busy} onClick={() => void act.run(() => api.voidDocument(d.id, drop.reason)).then((ok) => { if (ok) { setDrop(null); void reload() } })}>Withdraw</Button>
                  <Button variant="ghost" onClick={() => setDrop(null)}>Cancel</Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {isOwner && (
        <div className="mt-4 space-y-3 border-t border-foreground/5 pt-4">
          <h3 className="text-sm font-semibold">Add a document</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type"><NativeSelect value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as DocumentCategory })}>{Object.entries(DOCUMENT_CATEGORIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></Field>
            <Field label="Title"><Input value={f.title} placeholder="e.g. Employment contract 2026" onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-foreground/15 bg-card px-4 text-sm font-semibold hover:bg-foreground/5">
              {file ? file.name : 'Choose file'}
              <input type="file" className="hidden" accept={Object.keys(DOCUMENT_TYPES).join(',')} onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = '' }} />
            </label>
            <Label className="min-h-11 gap-3 font-normal"><Switch checked={f.employee_can_view} onCheckedChange={(v) => setF({ ...f, employee_can_view: v })} />Employee can view</Label>
          </div>
          {problem && <div className="text-sm text-red-700">{problem}</div>}
          <div className="flex items-center gap-3">
            <Button variant="dark" busy={act.busy} disabled={!file || !!problem || !f.title.trim()} onClick={() => void act.run(() => api.addDocument({ user_id: userId, ...f }, file!)).then((ok) => { if (ok) { setFile(null); setF({ ...f, title: '' }); void reload() } })}>Upload</Button>
            <ErrorBox error={act.error} />
          </div>
          <p className="text-xs text-foreground/50">PDF, JPEG, PNG or WebP, up to 10 MB. Files are private. They are never deleted; a document is withdrawn with a reason and stays in the record.</p>
        </div>
      )}
      {!isOwner && <ErrorBox error={act.error} />}
    </CardContent></Card>
  )
}
