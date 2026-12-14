// Gym mode: shows the workout running in Benchmark (on the phone) on the glasses,
// with a live rest timer. Benchmark posts it to the mailbox; we poll it here.
import { SYNC_URL } from './sync'
import { store } from './store'

export interface GymSet { type: string; done: boolean; w: string | null; r: number | null; t: number | null }
export interface GymEx { name: string; sets: GymSet[] }
export interface Active { id: string; name: string; start: number; unit: string; rest: { end: number; total: number } | null; exercises: GymEx[]; updatedAt?: number }

const ACTIVE_URL = SYNC_URL.replace('/meals', '/active')
export const gym = { active: null as Active | null, lastOk: 0 }

export async function pollActive(): Promise<boolean> {
  if (!store.syncKey) return false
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

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`

function setText(s: GymSet, unit: string): string {
  const parts: string[] = []
  if (s.w != null) parts.push(`${s.w} ${unit}`)
  if (s.r != null) parts.push(`x ${s.r}`)
  if (s.t != null) parts.push(mmss(s.t))
  const tag = s.type === 'w' ? 'Warm-up ' : s.type === 'd' ? 'Drop ' : ''
  return tag + (parts.join(' ') || 'set')
}

// The screen: current exercise, next set, progress and the rest timer.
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
    const next = a.exercises.slice(ei + 1).find(x => x.sets.some(s => !s.done))
    if (next) lines.push('', `Next: ${next.name}`)
  }
  lines.push('', `${done}/${total} sets done`)
  return lines.join('\n')
}
