// Gym mode: shows the workout running in Benchmark (on the phone) on the glasses,
// with a live rest timer. Benchmark posts it to the mailbox; we poll it here.
// Tap marks the next set done (starts the rest timer) and saves it back to the mailbox.
// Hold shows the full workout for a few seconds, then it goes back to the simple view.
import { SYNC_URL } from './sync'
import { store } from './store'

export interface GymSet { type: string; done: boolean; w: string | null; r: number | null; t: number | null }
export interface GymEx { name: string; sets: GymSet[] }
export interface Active { id: string; name: string; start: number; unit: string; rest: { end: number; total: number } | null; exercises: GymEx[]; updatedAt?: number }

export const REST_SEC = 90          // rest started by a tap (Benchmark's own rest length is not sent to the glasses)
export const DETAIL_MS = 5000       // how long the hold-to-see-workout view stays up
const SAVE_GRACE_MS = 10000         // after a local tap, don't let an older poll undo it

const ACTIVE_URL = SYNC_URL.replace('/meals', '/active')
export const gym = {
  active: null as Active | null,
  lastOk: 0,
  view: 'home' as 'home' | 'detail',
  detailUntil: 0,
  graceUntil: 0,
}

export async function pollActive(): Promise<boolean> {
  if (!store.syncKey) return false
  if (Date.now() < gym.graceUntil) return false
  try {
    const r = await fetch(ACTIVE_URL, { headers: { Authorization: `Bearer ${store.syncKey}` }, cache: 'no-store' })
    if (!r.ok) return false
    const d = await r.json()
    const a = d?.active as Active | null
    // ignore a workout nobody has touched in 6 hours (left running by mistake)
    const fresh = a && Date.now() - (a.updatedAt || a.start) < 6 * 3600e3
    const before = JSON.stringify(gym.active)
    gym.active = fresh ? a : null
    gym.lastOk = Date.now()
    return before !== JSON.stringify(gym.active)
  } catch { return false }
}

// Mark the next undone set done and start the rest timer. Returns null if nothing is left.
export function nextSet(a: Active, now = Date.now()): Active | null {
  const exercises = a.exercises.map(e => ({ ...e, sets: e.sets.map(s => ({ ...s })) }))
  for (const e of exercises) {
    const s = e.sets.find(x => !x.done)
    if (s) {
      s.done = true
      return { ...a, exercises, rest: { end: now + REST_SEC * 1000, total: REST_SEC }, updatedAt: now }
    }
  }
  return null
}

// Save the workout back to the mailbox so Benchmark and the other devices see the change.
export async function saveActive(a: Active): Promise<boolean> {
  if (!store.syncKey) return false
  try {
    const r = await fetch(ACTIVE_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${store.syncKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: a }),
    })
    return r.ok
  } catch { return false }
}

export function markLocalChange() { gym.graceUntil = Date.now() + SAVE_GRACE_MS }

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`

function setText(s: GymSet, unit: string): string {
  const parts: string[] = []
  if (s.w != null) parts.push(`${s.w} ${unit}`)
  if (s.r != null) parts.push(`x ${s.r}`)
  if (s.t != null) parts.push(mmss(s.t))
  const tag = s.type === 'w' ? 'Warm-up ' : s.type === 'd' ? 'Drop ' : ''
  return tag + (parts.join(' ') || 'set')
}

// The simple view: exercise, current set, the rest timer and the clock.
export function gymScreen(a: Active, now = Date.now()): string {
  const total = a.exercises.reduce((n, e) => n + e.sets.length, 0)
  const done = a.exercises.reduce((n, e) => n + e.sets.filter(s => s.done).length, 0)
  const ei = a.exercises.findIndex(e => e.sets.some(s => !s.done))
  const lines: string[] = [`${a.name.toUpperCase()}  -  ${mmss((now - a.start) / 1000)}`, '']

  if (a.rest && a.rest.end > now) {
    const left = (a.rest.end - now) / 1000
    const bar = Math.round(20 * (1 - left / Math.max(1, a.rest.total)))
    lines.push(`REST  ${mmss(left)}`, '[' + '#'.repeat(bar) + '-'.repeat(20 - bar) + ']', '')
  } else if (a.rest) lines.push('REST DONE - go!', '')

  if (ei < 0) lines.push(total ? 'All sets done. Finish in Benchmark.' : 'Add an exercise in Benchmark.')
  else {
    const e = a.exercises[ei]
    const si = e.sets.findIndex(s => !s.done)
    lines.push(e.name, `Set ${si + 1} of ${e.sets.length}:  ${setText(e.sets[si], a.unit)}`)
  }
  lines.push('', `${done}/${total} sets done`, 'Tap: set done   Hold: workout')
  return lines.join('\n')
}

// The hold view: the whole workout with finished sets marked. Goes away by itself.
export function gymDetail(a: Active, now = Date.now()): string {
  const left = Math.max(0, Math.ceil((gym.detailUntil - now) / 1000))
  const lines: string[] = [`${a.name.toUpperCase()}  -  workout`]
  for (const e of a.exercises) {
    lines.push(e.name)
    e.sets.forEach((s, i) => lines.push(`  ${s.done ? '[x]' : '[ ]'} ${i + 1}. ${setText(s, a.unit)}`))
  }
  lines.push('', `Back to the simple view in ${left} s`)
  return lines.join('\n')
}
