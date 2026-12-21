// Shared test setup for the demo backend: an in-memory localStorage.
export const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
}
export const { DemoApi } = await import('../data/demo')
export const { DEMO_PASSWORD } = await import('../data/seed')
export type Api = InstanceType<typeof DemoApi>
export const login = async (api: Api, who: string) => {
  await api.signOut()
  return api.signIn(`${who}@demo.test`, DEMO_PASSWORD)
}
export function freshApi() {
  store.clear()
  return new DemoApi()
}
