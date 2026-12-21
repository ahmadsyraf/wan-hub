// Picks the backend. See contract.ts for the data layer every screen uses.
import type { DataApi } from './contract'
import { DemoApi } from './demo'
import { SupabaseApi } from './supabase'

export * from './contract'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/**
 * A production build (`npm run build`) must have both Supabase variables. Without them it would silently run the
 * MOCK demo in the browser, so the app shows a setup error instead. The demo preview (`--mode preview`) and
 * `npm run dev` may run without them.
 */
export const missingConfig = !(url && key) && import.meta.env.PROD && import.meta.env.MODE !== 'preview'

export const api: DataApi = url && key ? new SupabaseApi(url, key) : new DemoApi()
