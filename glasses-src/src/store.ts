// Saved data. Inside the Even app it uses the bridge's storage (kept by the app);
// in a plain browser (preview) it falls back to localStorage.
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk'
import { type Entry, dayKey } from './entries'
import type { MyFood } from './foods'

let bridge: EvenAppBridge | null = null
export function useBridge(b: EvenAppBridge | null) { bridge = b }

async function get(key: string): Promise<string> {
  if (bridge) { try { const v = await bridge.getLocalStorage(key); if (v) return v } catch { /* fall back */ } }
  try { return localStorage.getItem(key) || '' } catch { return '' }
}
async function set(key: string, val: string) {
  try { localStorage.setItem(key, val) } catch { /* ignore */ }
  if (bridge) { try { await bridge.setLocalStorage(key, val) } catch { /* ignore */ } }
}

// Built-in sync key, so the glasses and Benchmark pair with no setup.
// It's public in this repo on purpose; it must match SYNC_KEY on Netlify and BUILTIN_GLASSES_KEY in index.html.
export const BUILTIN_SYNC_KEY = 'bm-g2-7Qx4Lr9KcVt2NwZp8HsJ3mYdF6aE'

const K = { key: 'bmfood.dgkey', queue: 'bmfood.queue', today: 'bmfood.today', copied: 'bmfood.copied', sync: 'bmfood.synckey', sent: 'bmfood.sent', myfoods: 'bmfood.myfoods' }

export interface Today { day: string; cal: number; p: number; n: number }

export const store = {
  queue: [] as Entry[],
  apiKey: '',
  today: { day: dayKey(Date.now()), cal: 0, p: 0, n: 0 } as Today,
  copiedAt: 0,
  syncKey: '',
  sentToday: { day: '', n: 0 },
  myFoods: [] as MyFood[], // Benchmark's My foods, last synced

  async load() {
    try { const m = JSON.parse((await get(K.myfoods)) || '[]'); if (Array.isArray(m)) this.myFoods = m } catch { this.myFoods = [] }
    this.apiKey = (await get(K.key)).trim()
    try { const q = JSON.parse((await get(K.queue)) || '[]'); if (Array.isArray(q)) this.queue = q } catch { this.queue = [] }
    try { const t = JSON.parse((await get(K.today)) || 'null'); if (t && t.day) this.today = t } catch { /* keep default */ }
    this.copiedAt = Number(await get(K.copied)) || 0
    this.syncKey = (await get(K.sync)).trim() || BUILTIN_SYNC_KEY
    try { const t = JSON.parse((await get(K.sent)) || 'null'); if (t && t.day) this.sentToday = t } catch { /* keep default */ }
    this.rollDay()
  },
  rollDay() {
    const d = dayKey(Date.now())
    if (this.today.day !== d) this.today = { day: d, cal: 0, p: 0, n: 0 }
  },
  async saveKey(k: string) { this.apiKey = k.trim(); await set(K.key, this.apiKey) },
  async add(entries: Entry[]) {
    this.queue.push(...entries)
    this.rollDay()
    for (const e of entries) if (e.day === this.today.day) {
      this.today.cal += (e.cal || 0) * e.qty; this.today.p += (e.p || 0) * e.qty; this.today.n++
    }
    await set(K.queue, JSON.stringify(this.queue))
    await set(K.today, JSON.stringify(this.today))
  },
  async remove(id: string) {
    this.queue = this.queue.filter(e => e.id !== id)
    await set(K.queue, JSON.stringify(this.queue))
  },
  async clear() { this.queue = []; await set(K.queue, '[]') },
  // An empty key goes back to the built-in one.
  async saveSyncKey(k: string) { await set(K.sync, k.trim()); this.syncKey = k.trim() || BUILTIN_SYNC_KEY },
  async markSent(ids: string[]) {
    const d = dayKey(Date.now())
    if (this.sentToday.day !== d) this.sentToday = { day: d, n: 0 }
    this.sentToday.n += ids.length
    this.queue = this.queue.filter(e => !ids.includes(e.id))
    await set(K.queue, JSON.stringify(this.queue))
    await set(K.sent, JSON.stringify(this.sentToday))
  },
  async saveMyFoods(list: MyFood[]) { this.myFoods = list; await set(K.myfoods, JSON.stringify(list)) },
  async markCopied() { this.copiedAt = Date.now(); await set(K.copied, String(this.copiedAt)) },
}

// What Benchmark's "From glasses" button reads from the clipboard.
export const PAYLOAD_TAG = 'BENCHMARK-GLASSES-V1:'
export function payload(entries: Entry[]): string {
  const slim = entries.map(({ via, at, ...e }) => ({ ...e, at, via }))
  return PAYLOAD_TAG + JSON.stringify({ v: 1, made: Date.now(), entries: slim })
}
