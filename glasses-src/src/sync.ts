// Automatic hand-off: logged meals go to a small private mailbox (Netlify),
// and Benchmark picks them up the next time it opens.
import { store } from './store'
import { type MyFood, toMyFood } from './foods'

export const SYNC_URL = 'https://benchmark-meals-sync.netlify.app/api/meals'
export type SyncStatus = 'off' | 'sending' | 'ok' | 'offline' | 'badkey'
export const sync = { status: (store.syncKey ? 'ok' : 'off') as SyncStatus, lastSent: 0 }

let busy: Promise<boolean> | null = null
// Sends everything still waiting. Resolves true when the list is empty afterwards.
export function pushQueue(): Promise<boolean> {
  if (!store.syncKey) { sync.status = 'off'; return Promise.resolve(false) }
  if (!store.queue.length) { sync.status = 'ok'; return Promise.resolve(true) }
  if (busy) return busy
  busy = (async () => {
    sync.status = 'sending'
    try {
      const entries = store.queue.slice(0, 200)
      const r = await fetch(SYNC_URL, {
        method: 'POST', headers: { Authorization: `Bearer ${store.syncKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries }),
      })
      if (r.status === 401) { sync.status = 'badkey'; return false }
      if (!r.ok) throw new Error(String(r.status))
      const { saved } = await r.json() as { saved: string[] }
      await store.markSent(saved || [])
      sync.status = 'ok'; sync.lastSent = Date.now()
      return store.queue.length === 0
    } catch { sync.status = 'offline'; return false }
    finally { busy = null }
  })()
  return busy
}

// Benchmark's My foods (saved and scanned), so the glasses can find them. Keeps the last copy when offline.
export async function pullMyFoods(): Promise<boolean> {
  if (!store.syncKey) return false
  try {
    const r = await fetch(SYNC_URL.replace(/\/meals$/, '/foods'), { headers: { Authorization: `Bearer ${store.syncKey}` }, cache: 'no-store' })
    if (!r.ok) return false
    const d = await r.json() as { foods?: unknown[] }
    const list = (Array.isArray(d.foods) ? d.foods : []).map(toMyFood).filter((x): x is MyFood => x !== null)
    await store.saveMyFoods(list)
    return true
  } catch { return false }
}

// Checks a key without sending anything (GET only reads the mailbox).
export async function testKey(key: string): Promise<'ok' | 'badkey' | 'offline'> {
  try {
    const r = await fetch(SYNC_URL, { headers: { Authorization: `Bearer ${key.trim()}` } })
    return r.status === 401 ? 'badkey' : r.ok ? 'ok' : 'offline'
  } catch { return 'offline' }
}
