import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, ErrorBox, Loading, PageHeader } from '@/components/app'
import { api } from '../../data/api'
import type { Customer } from '../../lib/types'
import { useAction, useAsync } from '../../lib/useAsync'

export default function Customers() {
  const [q, setQ] = useState('')
  const { data, error, loading, reload } = useAsync(() => api.listCustomers(q), [q])
  const [edit, setEdit] = useState<Partial<Customer> | null>(null)
  const act = useAction()

  return (
    <div className="space-y-4">
      <PageHeader title="Customers" action={<Button onClick={() => setEdit({ name: '', phone: '', company: '', notes: '' })}>+ New customer</Button>} />
      <Card><CardContent>
        <Input type="search" placeholder="Search name, phone or company" value={q} onChange={(e) => setQ(e.target.value)} />
      </CardContent></Card>
      <ErrorBox error={error} />
      <Card><CardContent>
        {loading ? <Loading /> : !data?.length ? <Empty><EmptyDescription>No customers found.</EmptyDescription></Empty> : (
          <div className="divide-y divide-foreground/5">
            {data.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <div className="font-semibold">{c.name}</div>
                  <div className="text-xs text-foreground/60">{[c.phone, c.company].filter(Boolean).join(' · ') || '–'}</div>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Link to={`/orders/list/completed?q=${encodeURIComponent(c.name)}`} className="rounded-lg px-2 py-1 text-xs font-semibold underline">History</Link>
                  <Link to={`/orders/list/all?q=${encodeURIComponent(c.name)}`} className="rounded-lg px-2 py-1 text-xs font-semibold underline">Open orders</Link>
                  <Button variant="ghost" className="min-h-8 px-2 text-xs" onClick={() => setEdit(c)}>Edit</Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent></Card>
      <Dialog open={!!edit} onOpenChange={(o) => { if (!o) setEdit(null) }}><DialogContent><DialogHeader><DialogTitle>{edit?.id ? 'Edit customer' : 'New customer'}</DialogTitle></DialogHeader>
        {edit && (
          <div className="space-y-3">
            <Field label="Name *"><Input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Phone"><Input type="tel" value={edit.phone ?? ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
            <Field label="Company"><Input value={edit.company ?? ''} onChange={(e) => setEdit({ ...edit, company: e.target.value })} /></Field>
            <Field label="Notes"><Textarea value={edit.notes ?? ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
            <ErrorBox error={act.error} />
            <Button busy={act.busy} disabled={!edit.name?.trim()} onClick={() => void act.run(async () => { await api.saveCustomer({ ...edit, name: edit.name ?? '' }); setEdit(null); void reload() })}>
              Save
            </Button>
          </div>
        )}
      </DialogContent></Dialog>
    </div>
  )
}
