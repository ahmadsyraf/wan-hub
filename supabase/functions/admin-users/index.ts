// Supabase Edge Function: Owner-only account management.
// Creating accounts and blocking sign-in needs the service role key, which must
// never reach the browser, so it lives here.
// Actions: create, set_active, set_password.
// Staff may sign in with an ID instead of an email: the app sends <id>@staff.wanadvertising.com (lib/loginId.ts).
// That address never receives mail; accounts are created already confirmed.
// NOTE: written for Phase 1 but not yet run against a real Supabase project.

import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    })
    const { data: who } = await caller.auth.getUser()
    if (!who.user) return json({ error: 'Not signed in' }, 401)
    const { data: me } = await service.from('profiles').select('role, active').eq('id', who.user.id).single()
    if (!me || me.role !== 'owner' || !me.active) return json({ error: 'Only the Owner can do this' }, 403)

    const body = await req.json()
    if (body.action === 'create') {
      const { email, password, full_name, phone, role, department, job_title } = body
      if (!['owner', 'admin', 'designer', 'production'].includes(role)) return json({ error: 'Invalid role' }, 400)
      if (typeof password !== 'string' || password.length < 8) return json({ error: 'Password must be at least 8 characters' }, 400)
      const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true })
      if (error) return json({ error: error.message }, 400)
      const { error: pe } = await service.from('profiles').insert({
        id: data.user.id, email, full_name, phone: phone ?? '', role, department: department ?? '', job_title: job_title ?? '',
      })
      if (pe) {
        await service.auth.admin.deleteUser(data.user.id)
        return json({ error: pe.message }, 400)
      }
      await service.from('audit_log').insert({ actor_id: who.user.id, action: 'CREATE_ACCOUNT', table_name: 'profiles', record_id: data.user.id, after: { email, role } })
      return json({ ok: true })
    }

    if (body.action === 'set_active') {
      const { user_id, active } = body
      if (user_id === who.user.id) return json({ error: 'You cannot deactivate your own account' }, 400)
      const { error } = await service.from('profiles').update({ active: !!active }).eq('id', user_id)
      if (error) return json({ error: error.message }, 400)
      // Block sign-in and refresh; existing access tokens expire within the JWT lifetime,
      // and RLS already returns nothing for inactive profiles.
      const { error: be } = await service.auth.admin.updateUserById(user_id, { ban_duration: active ? 'none' : '876000h' })
      if (be) return json({ error: be.message }, 400)
      await service.from('audit_log').insert({ actor_id: who.user.id, action: active ? 'ACTIVATE' : 'DEACTIVATE', table_name: 'profiles', record_id: user_id })
      return json({ ok: true })
    }

    if (body.action === 'set_password') {
      const { user_id, password } = body
      if (typeof password !== 'string' || password.length < 8) return json({ error: 'Password must be at least 8 characters' }, 400)
      const { error } = await service.auth.admin.updateUserById(user_id, { password })
      if (error) return json({ error: error.message }, 400)
      await service.from('audit_log').insert({ actor_id: who.user.id, action: 'RESET_PASSWORD', table_name: 'profiles', record_id: user_id })
      return json({ ok: true })
    }

    return json({ error: 'Unknown action' }, 400)
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
