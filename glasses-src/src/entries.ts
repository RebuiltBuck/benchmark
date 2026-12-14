// Turns parsed pieces + matched foods into Benchmark food entries.
// Entry shape matches Benchmark's S.meals[day].entries items:
// { id, meal, name, serv, qty, cal, p, c, f, sug, fib, na, satf, chol } — facts are per serving, qty multiplies.

import { type Food, type FoodRow, type Facts, type MyFood, NUTR_KEYS, bestFoods, prepRows, searchMyFoods, usdaWords } from './foods'
import { type Meal, type Piece, splitPieces } from './parse'
export type { Meal }

export interface Entry extends Facts {
  id: string; day: string; meal: Meal; name: string; serv: string; qty: number; at: number; via: 'glasses'
}

export interface DraftItem {
  piece: Piece
  matches: Food[]
  pick: number          // index into matches, -1 when nothing matched
  qty: number           // servings
  serv: string
  servG: number         // grams in one serving
  approx: boolean       // amount was a guess (unit not found for this food)
}

export interface Draft { day: string; meal: Meal; items: DraftItem[]; heard: string }

const pad = (n: number) => String(n).padStart(2, '0')
export const dayKey = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
export const uid = () => 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)

// same rule as Benchmark's mealGuess()
export function mealGuess(now = new Date()): Meal {
  const h = now.getHours() + now.getMinutes() / 60
  return h < 10.5 ? 'b' : h < 15 ? 'l' : h < 21 ? 'd' : 's'
}

const round = (k: string, v: number) => (k === 'cal' || k === 'na' || k === 'chol' ? Math.round(v) : Math.round(v * 10) / 10)
const g0 = (g: number) => String(Math.round(g))
const servLabel = (label: string, g: number) => (/^\d[\d./ ]* ?g$/.test(label) ? label : `${label} (${g0(g)} g)`)

const FIXED: Record<string, [string, number]> = {
  oz: ['1 oz', 28.35], floz: ['1 fl oz', 29.6], lb: ['1 lb', 453.6], pint: ['1 pint', 473], shot: ['1 shot', 44], splash: ['1 tbsp', 15], handful: ['1 handful', 28],
}
// words that can stand in for the spoken unit inside a USDA portion label
const UNIT_WORDS: Record<string, string[]> = {
  cup: ['cup'], tbsp: ['tbsp', 'tablespoon'], tsp: ['tsp', 'teaspoon'], slice: ['slice', 'piece'], piece: ['piece', 'pieces', 'nugget', 'wing', 'item'],
  scoop: ['scoop'], can: ['can'], bottle: ['bottle'], glass: ['cup', 'glass'], strip: ['strip', 'slice'], stick: ['stick'], bar: ['bar'],
  packet: ['packet', 'package', 'pouch', 'container'], container: ['container', 'cup'], link: ['link', 'sausage'], patty: ['patty'],
  fillet: ['fillet', 'filet'], bowl: ['bowl', 'cup'], plate: ['plate', 'serving'], serving: ['serving', 'sandwich', 'burrito', 'order'],
}

function leadAmount(label: string): number {
  const m = label.match(/^(\d+)\s+(\d+)\/(\d+)|^(\d+)\/(\d+)|^(\d+(?:\.\d+)?)/)
  if (!m) return 1
  if (m[1]) return +m[1] + +m[2] / +m[3]
  if (m[4]) return +m[4] / +m[5]
  return +m[6]
}

function portionFor(food: Food, piece: Piece): { serv: string; servG: number; qty: number; approx: boolean } {
  const { unit, size } = piece
  let qty = piece.qty
  if (unit === 'g') return { serv: '1 g', servG: 1, qty, approx: false }
  if (FIXED[unit]) { const [l, g] = FIXED[unit]; return { serv: servLabel(l, g), servG: g, qty, approx: unit === 'handful' || unit === 'splash' } }
  const ps = food.portions
  if (unit && UNIT_WORDS[unit]) {
    const words = UNIT_WORDS[unit]
    const hit = ps.find(p => words.some(w => new RegExp(`^[\\d./ ]+(${size ? size + ' ' : ''})?${w}s?\\b`, 'i').test(p.label)))
      || ps.find(p => words.some(w => new RegExp(`^[\\d./ ]+(\\w+ )?${w}s?\\b`, 'i').test(p.label)))
      || ps.find(p => words.some(w => new RegExp(`\\b${w}s?\\b`, 'i').test(p.label)))
    if (hit) {
      // "12 oz can", "16.9 fl oz bottle": the number is the size, not a count
      const amt = /^[\d./ ]+\s*(fl oz|oz|ml|g)\b/i.test(hit.label) ? 1 : leadAmount(hit.label) || 1
      if (amt === 1) return { serv: servLabel(hit.label, hit.g), servG: hit.g, qty, approx: false }
      const per = hit.g / amt
      const base = hit.label.replace(/^[\d./ ]+/, '').replace(/\s*\(.*\)$/, '')
      return { serv: servLabel('1 ' + base.replace(/s\b/, ''), per), servG: per, qty, approx: false }
    }
    // spoon sizes from a cup portion
    const cup = ps.find(p => /^[\d./ ]+cups?\b/.test(p.label))
    if (cup && (unit === 'tbsp' || unit === 'tsp')) {
      const per = cup.g / leadAmount(cup.label) / (unit === 'tbsp' ? 16 : 48)
      return { serv: servLabel(unit === 'tbsp' ? '1 tbsp' : '1 tsp', per), servG: per, qty, approx: false }
    }
    if (unit === 'scoop') return { serv: servLabel('1 scoop', 30), servG: 30, qty, approx: true }
    // unknown unit for this food: fall through to the usual serving and flag it
    const d = food.def
    return { serv: d.exact ? d.label : servLabel(d.label, d.g), servG: d.g, qty, approx: true }
  }
  if (size) {
    const hit = ps.find(p => new RegExp(`\\b${size}\\b`, 'i').test(p.label))
    if (hit) return { serv: servLabel(hit.label, hit.g), servG: hit.g, qty, approx: false }
  }
  const d = food.def
  const amt = leadAmount(d.label)
  // "2 eggs" with a default of "1 large egg" -> 2 x 1 large; default of "2 slices" and said "3 slices" handled above
  if (amt !== 1 && piece.qtySaid && amt > 1 && /^\d+$/.test(String(amt))) {
    const per = d.g / amt
    const base = d.label.replace(/^[\d./ ]+/, '').replace(/\s*\(.*\)$/, '')
    return { serv: servLabel('1 ' + base.replace(/s\b/, ''), per), servG: per, qty, approx: false }
  }
  // "chicken nuggets" with no count: a usual multi-piece serving beats one nugget
  if (!piece.qtySaid && /s$/.test(piece.food) && amt === 1 && d.g < 25) {
    const multi = ps.find(p => { const a = leadAmount(p.label); return a >= 4 && a <= 12 && Number.isInteger(a) && !/oz|fl|cup|tbsp|tsp|g\b/.test(p.label) })
    if (multi) return { serv: servLabel(multi.label, multi.g), servG: multi.g, qty: 1, approx: false }
  }
  if (amt > 1 && /^\d+ scoops?\b/.test(d.label)) { const per = d.g / amt; return { serv: servLabel('1 scoop', per), servG: per, qty: piece.qtySaid ? qty : 1, approx: false } }
  if (!piece.qtySaid) qty = 1
  return { serv: d.exact ? d.label : servLabel(d.label, d.g), servG: d.g, qty, approx: false }
}

export function makeItem(piece: Piece, matches: Food[], pick: number): DraftItem {
  if (pick < 0 || !matches[pick]) return { piece, matches, pick: -1, qty: piece.qty, serv: '', servG: 0, approx: false }
  const p = portionFor(matches[pick], piece)
  return { piece, matches, pick, ...p }
}

let _byName: Map<string, FoodRow> | null = null, _rowsRef: FoodRow[] | null = null
export function searchFoods(rows: FoodRow[], q: string, max = 8): Food[] {
  if (_rowsRef !== rows) { _byName = prepRows(rows); _rowsRef = rows }
  return bestFoods(rows, _byName!, q, max)
}

// "spaghetti with meat sauce" is one dish when the food list has it as one
function mergeDishes(rows: FoodRow[], pieces: Piece[]): Piece[] {
  const out: Piece[] = []
  for (const pc of pieces) {
    const prev = out[out.length - 1]
    if (prev && (pc.join === 'with' || pc.join === 'and') && !pc.qtySaid && !pc.unit) {
      const phrase = `${prev.food} ${pc.join} ${pc.food}`
      const want = usdaWords(phrase).filter(w => w !== 'with' && w !== 'and')
      const hit = searchFoods(rows, phrase, 1)[0]
      if (hit && hit.common) {
        const nw = usdaWords(hit.name.replace(/\(.*?\)/g, '').split(',')[0])
        const covered = want.every(w => nw.some(x => x.startsWith(w) || w.startsWith(x)))
        const extra = nw.filter(x => !want.some(w => x.startsWith(w) || w.startsWith(x)) && !['with', 'and', 'no', 'dressing', 'sauce'].includes(x)).length
        if (covered && extra === 0) { out[out.length - 1] = { ...prev, food: phrase, said: `${prev.said} ${pc.join} ${pc.said}` }; continue }
      }
    }
    out.push(pc)
  }
  return out
}

// Your own foods (My foods from Benchmark) are tried first, then the USDA list.
export function buildDraft(rows: FoodRow[], heard: string, now = new Date(), mine: MyFood[] = []): Draft {
  const parsed = splitPieces(heard)
  const pieces = mergeDishes(rows, parsed.pieces)
  const items = pieces.map(pc => {
    const m = searchMyFoods(mine, pc.food, 8)
    const matches = m.length ? m : searchFoods(rows, pc.food, 8)
    return makeItem(pc, matches, matches.length ? 0 : -1)
  })
  const d = new Date(now); d.setDate(d.getDate() + parsed.dayOffset)
  return { day: dayKey(d.getTime()), meal: parsed.meal || mealGuess(now), items, heard }
}

export function itemFacts(it: DraftItem): Facts {
  const f = it.matches[it.pick]
  const out: Facts = {}
  if (!f) return out
  for (const k of NUTR_KEYS) { const v = f.per100[k]; if (v != null) out[k] = round(k, (v * it.servG) / 100) }
  if (it.serv === '1 g') for (const k of NUTR_KEYS) { const v = f.per100[k]; if (v != null) out[k] = (v / 100) } // per gram, like Benchmark's gram mode
  return out
}

export function itemTotal(it: DraftItem, k: 'cal' | 'p' | 'c' | 'f'): number {
  const f = itemFacts(it)[k]
  return f == null ? 0 : f * it.qty
}

export function draftTotals(d: Draft) {
  const t = { cal: 0, p: 0, c: 0, f: 0 }
  for (const it of d.items) if (it.pick >= 0) { t.cal += itemTotal(it, 'cal'); t.p += itemTotal(it, 'p'); t.c += itemTotal(it, 'c'); t.f += itemTotal(it, 'f') }
  return t
}

export function toEntries(d: Draft): Entry[] {
  const at = Date.now()
  return d.items.filter(it => it.pick >= 0).map(it => ({
    id: uid(), day: d.day, meal: d.meal, name: it.matches[it.pick].name, serv: it.serv,
    qty: Math.round(it.qty * 100) / 100, at, via: 'glasses' as const, ...itemFacts(it),
  }))
}

// "2 large eggs" style amount for the small screen
const SIZES = /^(small|medium|large|regular|thin|thick|extra|jumbo|mini|miniature)$/
const NO_PLURAL = /^(oz|fl|g|lb|tbsp|tsp|ml|small|medium|large|regular|small\/regular|serving|of)$/
export function amountLabel(it: DraftItem): string {
  const q = Math.round(it.qty * 100) / 100
  const qs = q === 0.5 ? '1/2' : q === 0.25 ? '1/4' : q === 1.5 ? '1 1/2' : String(q)
  if (it.serv === '1 g') return `${q} g`
  const s = it.serv.replace(/\s*\([^)]*\)/g, '').split(',')[0].trim()
  const m = s.match(/^([\d./ ]+)\s+(.*)$/)
  if (!m) return q === 1 ? s : `${qs} x ${s}`
  const lead = m[1].trim()
  const toks = m[2].split(' ').filter(Boolean)
  // "1 Big Mac" for Big Mac, "3 nuggets" for Chicken nuggets: the name already says what it is
  const nm = it.matches[it.pick]?.name.toLowerCase() || ''
  if (lead === '1' && toks.length && toks.every(t => nm.includes(t.toLowerCase().replace(/s$/, '')))) return qs
  let take = toks.length > 1 && SIZES.test(toks[0]) && !/^(or|to|fast|food|order|serving|size)$/.test(toks[1]) ? toks.slice(0, 2) : toks.slice(0, 1)
  if (lead === '1' && take.length > 1 && nm.includes(take[take.length - 1].toLowerCase().replace(/s$/, ''))) take = take.slice(0, -1)
  if (lead !== '1') return q === 1 ? `${lead} ${take.join(' ')}` : `${qs} x ${lead} ${take.join(' ')}`
  const last = take[take.length - 1]
  if (q > 1 && !NO_PLURAL.test(last) && /^[a-z]+$/i.test(last) && !/s$/.test(last)) take[take.length - 1] = last.replace(/(ch|sh|x)$/, '$1e').replace(/y$/, 'ie').replace(/ty$/, 'tie') + 's'
  return `${qs} ${take.join(' ')}`
}

export function shortName(name: string, max = 30): string {
  let s = name.replace(/\s*\([^)]*\)/g, '').replace(/, (raw|NFS|NS as to .*|without salt|with salt|enriched|commercially prepared|all commercial varieties)\b/gi, '')
  if (/^[A-Z'.& ]{4,}, /.test(s)) s = s.replace(/^([A-Z'.& ]+), /, (_m, b) => b.charAt(0) + b.slice(1).toLowerCase() + ' ') // "McDONALD'S, BIG MAC"
  if (s.length <= max) return s
  const cut = s.slice(0, max)
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 6)).replace(/[,\s]+$/, '') + '...'
}

export { splitPieces }
