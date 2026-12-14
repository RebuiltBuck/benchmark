// Food lookup, ported from Benchmark's own USDA search (index.html, "USDA common foods")
// so a food matched on the glasses is the same food Benchmark would pick.
// Data file: Benchmark's foods-usda.txt, values per 100 g.
// line: name|group|cal|p|c|f|sug|fib|na|satf|chol|portions "label:grams;..."|common name|full name

export const NUTR_KEYS = ['cal', 'p', 'c', 'f', 'sug', 'fib', 'na', 'satf', 'chol'] as const
export type NutrKey = (typeof NUTR_KEYS)[number]
export type Facts = Partial<Record<NutrKey, number>>

export interface Portion { label: string; g: number; exact?: boolean } // exact: show the label as is, no "(g g)" added
export interface FoodRow {
  i: number; name: string; g: string; v: string[]; ps: string; com: string; full: string
  words: string[]; first: string
}
export interface Food {
  id: string; name: string; per100: Facts; portions: Portion[]; def: Portion; common: boolean
}

const USDA_PREF: Record<string, RegExp> = {
  pepper: /^peppers, sweet, (red|green), raw/, egg: /^egg, whole, (raw, fresh|cooked, (fried|hard-boiled|scrambled))/,
  rice: /^rice, (white|brown), (long|medium)-grain, (regular, )?(enriched, )?cooked/,
  chicken: /^chicken, broilers or fryers, (breast|thigh|drumstick|wing), meat only, cooked, (roasted|rotisserie)/,
  sausage: /^pork sausage, link\/patty, cooked|^sausage, (italian, pork|turkey), cooked/, fries: /^potatoes, french fried/,
  french: /^potatoes, french fried/, oatmeal: /^cereals, oats, (regular and quick, not fortified, dry|instant, fortified, plain)/,
  oats: /^cereals, oats, (regular and quick, not fortified, dry|instant, fortified, plain)/, croissant: /^croissants, butter/,
  apple: /^apples, raw, with skin/, salmon: /^fish, salmon, atlantic, farmed, cooked/, tuna: /^fish, tuna, light, canned in water/,
  bread: /^bread, (white|whole-wheat), commercially prepared$/, milk: /^milk, (whole|reduced fat|lowfat|nonfat)/,
  potato: /^potatoes, (baked|boiled), flesh and skin|^potatoes, russet, flesh and skin, baked/,
  beef: /^beef, ground, (8\d|9\d)% lean meat \/ \d+% fat, (patty|crumbles), cooked/,
  ground: /^beef, ground, (8\d|9\d)% lean meat \/ \d+% fat, (patty|crumbles), cooked/, bacon: /^pork, cured, bacon, .*cooked/,
  turkey: /^turkey, ground, cooked|^turkey, (whole|breast), meat only, cooked/, avocado: /^avocados, raw, all commercial/,
  pasta: /^pasta, cooked, enriched/, spaghetti: /^spaghetti, cooked|^pasta, cooked, enriched/, banana: /^bananas, raw/, onion: /^onions, raw/,
}
const USDA_SYN: Record<string, string[]> = {
  bell: ['sweet', 'bell'], oatmeal: ['oats', 'oatmeal'], fries: ['french', 'fries'], ketchup: ['catsup', 'ketchup'],
  soda: ['carbonated', 'soda', 'cola'], steak: ['steak', 'beef'], scallion: ['onions', 'scallion'], scallions: ['onions', 'scallion'],
  garbanzo: ['chickpeas', 'garbanzo'], hotdog: ['frankfurter'], pb: ['peanut'], oj: ['orange'], eggs: ['egg'], potatoes: ['potato'], tomatoes: ['tomato'],
}

export const usdaWords = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim().split(' ').filter(Boolean)

export function usdaParse(txt: string): FoodRow[] {
  return txt.trim().split('\n').map((l, i) => {
    const a = l.split('|')
    return {
      i, name: a[0], g: a[1], v: a.slice(2, 11), ps: a[11] || '', com: a[12] || '', full: a[13] || '',
      words: usdaWords(a[0].replace(', no dressing', '') + ' ' + (a[12] || '') + ' ' + (a[13] || '')),
      first: usdaWords(a[0])[0] || '',
    }
  })
}

const fracFix = (s: string) => s.replace(/^1 (cup|tbsp|tsp|oz|slice|piece)s?\b/, '1 $1')

function usdaPortions(r: FoodRow): Portion[] {
  const ps = (r.ps ? r.ps.split(';') : [])
    .map(x => { const j = x.lastIndexOf(':'); return { label: fracFix(x.slice(0, j)), g: parseFloat(x.slice(j + 1)) } })
    .filter(p => p.g > 0)
  if (!ps.some(p => p.g === 100 && /^100 g/.test(p.label))) ps.push({ label: '100 g', g: 100 })
  if (!ps.some(p => /^1 oz\b/.test(p.label))) ps.push({ label: '1 oz', g: 28.35 })
  return ps
}

function usdaDefault(ps: Portion[], name: string): Portion {
  const st = usdaWords(name)[0] || 'x'
  const stem = st.replace(/(es|s)$/, '')
  const one = new RegExp(`^1 (${stem}|fruit|whole)`)
  const ok = (p: Portion) => !/^1 oz\b|^100 g|bunch|\bhead\b|loaf|\bpie\b|\bcake\b, |crumbs|cubes|diced|chopped|shredded|melted|package|quart|liter|gallon|pound|\bbag\b/.test(p.label)
  const unit = /^1 (slice|piece|item|serving|sandwich|burger|bar|container|link|patty|fillet|egg|breast|scoop|can|bottle|cookie|muffin|bagel|tortilla|taco|wrap|order)\b/
  return ps.find(p => /medium/.test(p.label) && ok(p)) || ps.find(p => one.test(p.label)) || ps.find(p => unit.test(p.label))
    || ps.find(p => /^1 (large|regular|small)\b/.test(p.label)) || ps.find(p => /NLEA/.test(p.label)) || ps.find(p => /^1 cup\b/.test(p.label) && ok(p)) || ps.find(ok) || ps[0]
}

export function usdaFood(r: FoodRow): Food {
  const per100: Facts = {}
  NUTR_KEYS.forEach((k, j) => { const x = parseFloat(r.v[j]); if (!isNaN(x)) per100[k] = x })
  const portions = usdaPortions(r)
  const def = r.g === 'C' ? portions[0] : usdaDefault(portions, r.name)
  return { id: 'u-' + r.i, name: r.name, per100, portions, def, common: r.g === 'C' }
}

export function usdaSearch(rows: FoodRow[], q: string, max = 8): Food[] {
  const qs = usdaWords(q.replace(/hot ?dogs?/gi, 'frankfurter'))
  if (!qs.length) return []
  const alts = qs.map(w => {
    const a = new Set([w, ...(USDA_SYN[w] || [])])
    if (w.length > 3 && w.endsWith('es')) a.add(w.slice(0, -2))
    if (w.length > 3 && w.endsWith('s')) a.add(w.slice(0, -1))
    return [...a]
  })
  const out: [number, FoodRow][] = []
  for (const r of rows) {
    let ok = true, sc = 0
    for (let i = 0; i < alts.length && ok; i++) {
      let hit = false
      for (const a of alts[i]) {
        if (r.words.some(w => w.startsWith(a))) {
          hit = true
          if (r.words.includes(a) || r.words.includes(a + 's') || r.words.includes(a + 'es')) sc += 2
          break
        }
      }
      if (!hit) ok = false
    }
    if (!ok) continue
    if (alts[0].some(a => r.first === a || r.first === a + 's' || r.first === a + 'es')) sc += 10
    else if (alts[0].some(a => r.first.startsWith(a))) sc += 5
    const ln = (r.full || r.name).toLowerCase()
    if (alts.some(al => al.some(a => USDA_PREF[a] && USDA_PREF[a].test(ln)))) sc += 14
    if (/(^|, )raw\b/.test(ln) && /^(09|11)/.test(r.g)) sc += 3
    if (/\bcooked\b/.test(ln)) sc += 1
    if (r.g === '21' || r.g === '36') sc -= 3
    if (r.g === 'C') {
      const nw = usdaWords(r.name)
      const head = usdaWords(r.name.split(',')[0].replace(/\(.*?\)/g, '').split(' with ')[0]).pop() || ''
      sc = 30 + (alts.every(al => al.some(a => nw.some(w => w.startsWith(a)))) ? 6 : 0)
        + (alts.some(al => al.some(a => head === a || head === a + 's' || a === head + 's')) ? 4 : 0) - r.i * 0.01
      out.push([sc, r]); continue
    }
    sc -= r.name.split(',').length * 0.8 + r.name.length / 60
    out.push([sc, r])
  }
  return out.sort((a, b) => b[0] - a[0]).slice(0, max).map(x => usdaFood(x[1]))
}

// Search that drops words from the end until something matches, so
// "grilled chicken breast from the cafeteria" still finds chicken breast.
export function findFoods(rows: FoodRow[], q: string, max = 8): Food[] {
  let words = usdaWords(q)
  while (words.length) {
    const hits = usdaSearch(rows, words.join(' '), max)
    if (hits.length) return hits
    // drop the least useful word: trailing first, then leading adjectives
    words = words.length > 2 ? words.slice(0, -1) : words.slice(1)
  }
  return []
}

// ---------------------------------------------------------------------------
// My foods: the saved and scanned foods from Benchmark (synced through the mailbox).
// Their facts are per serving, so the serving is the one portion.

export interface MyFood { name: string; serv: string; facts: Facts }

export function toMyFood(f: any): MyFood | null {
  if (!f || typeof f.name !== 'string' || !f.name.trim()) return null
  const facts: Facts = {}
  for (const k of NUTR_KEYS) { const v = Number(f[k]); if (f[k] != null && Number.isFinite(v)) facts[k] = v }
  return { name: f.name.trim(), serv: String(f.serv || '1 serving'), facts }
}

export function myFoodAsFood(m: MyFood, i: number): Food {
  const gm = m.serv.match(/(\d+(?:\.\d+)?)\s*g\b/) // "2 tbsp (30 g)" -> 30; no grams -> 100, which keeps the facts as they are
  const g = gm ? parseFloat(gm[1]) : 100
  const per100: Facts = {}
  for (const k of NUTR_KEYS) { const v = m.facts[k]; if (v != null) per100[k] = (v * 100) / g }
  const portion: Portion = { label: m.serv, g, exact: true }
  return { id: 'm-' + i, name: m.name, per100, portions: [portion], def: portion, common: false }
}

export function searchMyFoods(list: MyFood[], q: string, max = 8): Food[] {
  const qw = usdaWords(q).map(sing).filter(w => !['a', 'an', 'the', 'of', 'some', 'and', 'with'].includes(w))
  if (!qw.length) return []
  const hits: [number, number][] = []
  list.forEach((m, i) => {
    const nw = usdaWords(m.name).map(sing)
    if (qw.every(w => nw.includes(w))) hits.push([nw.length - qw.length, i]) // fewest extra words first
  })
  hits.sort((a, b) => a[0] - b[0])
  return hits.slice(0, max).map(([, i]) => myFoodAsFood(list[i], i))
}

// ---------------------------------------------------------------------------
// Best single pick for spoken food. Benchmark's search ranks for a list you scroll;
// the glasses auto-pick the top hit, so this layer favors the plain everyday food
// ("milk" -> 2% milk, not "oatmeal made with milk").

// Everyday words pinned to one exact food row (checked against the list at load).
const PINS: [RegExp, string][] = [
  [/^(milk|2% milk|two percent milk|reduced fat milk|low fat milk|lowfat milk)$/, 'Reduced fat milk, 2% milkfat, fluid, with added vitamin A and vitamin D'],
  [/^(skim milk|nonfat milk|fat free milk)$/, 'Nonfat milk, fluid'],
  [/^(coffee|black coffee|regular coffee|drip coffee|hot coffee|iced coffee)$/, 'Coffee, brewed, prepared with tap water'],
  [/^(toast|white toast|toasted bread|white bread toast)$/, 'White bread, toasted'],
  [/^(wheat toast|whole wheat toast)$/, 'Wheat bread, toasted'],
  [/^(bread|white bread)$/, 'White bread'],
  [/^(wheat bread|whole wheat bread)$/, 'Wheat bread'],
  [/^(peanut butter|creamy peanut butter|smooth peanut butter)$/, 'Peanut butter, smooth'],
  [/^(crunchy peanut butter|chunky peanut butter)$/, 'Peanut butter, chunky'],
  [/^(bacon|bacon strips?|strips? bacon|crispy bacon)$/, 'Pork bacon, cooked, baked'],
  [/^(cheese|cheddar|cheddar cheese|sharp cheddar)$/, 'Cheddar cheese'],
  [/^(american cheese|kraft singles?|cheese singles?)$/, 'Pasteurized process cheese, American'],
  [/^(broccoli|steamed broccoli|cooked broccoli)$/, 'Steamed broccoli'],
  [/^(greek yogurt|plain greek yogurt|nonfat greek yogurt)$/, 'Greek yogurt, plain, nonfat'],
  [/^(cottage cheese)$/, 'Cottage cheese, lowfat, 2% milkfat'],
  [/^(fried eggs?|eggs? fried|eggs? over (easy|medium|hard)|eggs? sunny side up|over easy eggs?|sunny side up eggs?)$/, 'Fried egg'],
  [/^(cheeseburgers?)$/, 'Cheeseburger'],
  [/^(butter)$/, 'Butter, salted'],
  [/^(water|glass of water|bottle of water|bottled water)$/, 'Water, tap, drinking'],
  [/^(chips|potato chips)$/, 'Potato chips, lightly salted'],
  [/^(beers?)$/, 'Beer'],
  [/^(chicken|chicken breasts?|grilled chicken|grilled chicken breasts?)$/, 'Grilled chicken breast'],
  [/^(protein shakes?|whey|whey protein|protein powder|protein)$/, 'Whey protein powder isolate'],
  [/^(burgers?|hamburgers?)$/, 'Hamburger'],
  [/^(fries|french fries)$/, 'French fries'],
  [/^(whole milk)$/, 'Whole milk, 3.25% milkfat, with added vitamin D'],
  [/^(pancakes?)$/, 'Pancakes'],
  [/^(waffles?)$/, 'Waffle'],
  [/^(wine|red wine|glass of wine)$/, 'Red wine'],
  [/^(white wine)$/, 'Wine, table, white'],
  [/^(gatorade|sports drinks?)$/, 'Gatorade'],
  [/^(protein bars?)$/, 'Protein bar'],
  [/^(salad|side salad|garden salad|green salad)$/, 'Garden salad, no dressing'],
  [/^(marinara|marinara sauce|pasta sauce|spaghetti sauce|red sauce|tomato sauce)$/, 'Pasta sauce, spaghetti/marinara'],
]

const FREE = new Set(['raw', 'cooked', 'plain', 'whole', 'regular', 'prepared', 'nfs', 'commercially', 'all', 'fresh', 'brewed', 'roasted', 'baked',
  'boiled', 'grilled', 'steamed', 'any', 'size', 'ns', 'from', 'varieties', 'fluid', 'type', 'style', 'drinking', 'tap', 'enriched', 'fried',
  'with', 'skin', 'flesh', 'meat', 'only', 'commercial', 'restaurant', 'homemade', 'fast', 'food', 'salted', 'medium', 'cut', 'sliced', 'drained',
  'solids', 'liquid', 'unenriched', 'dressing', 'no', 'added', 'vitamin', 'a', 'd', 'and', 'or', 'the', 'of', 'in', 'to', 'made'])
const BAD = /\b(powder|mix|dry|dehydrated|concentrate|unprepared|imitation|substitute|liqueur|babyfood|infant|toddler|low sodium|no salt|reduced sodium|without salt|lactose|meatless|frozen|canned|uncooked|not reconstituted|flavored|fortified|olestra|diet)\b/g
const sing = (w: string) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w)

export function prepRows(rows: FoodRow[]) {
  const byName = new Map<string, FoodRow>()
  for (const r of rows) if (!byName.has(r.name)) byName.set(r.name, r)
  return byName
}

export function bestFoods(rows: FoodRow[], byName: Map<string, FoodRow>, q: string, max = 8): Food[] {
  const qn = q.toLowerCase().trim()
  const pinned: Food[] = []
  for (const [re, name] of PINS) if (re.test(qn)) { const r = byName.get(name); if (r) pinned.push(usdaFood(r)); break }
  const cands = (() => {
    let words = usdaWords(qn)
    while (words.length) {
      const hits = usdaSearchRows(rows, words.join(' '), 60)
      if (hits.length) return { hits, used: words }
      words = words.length > 2 ? words.slice(0, -1) : words.slice(1)
    }
    return { hits: [] as FoodRow[], used: [] as string[] }
  })()
  const qw = cands.used.map(sing)
  const qset = new Set(qw)
  const head = qw[qw.length - 1] || ''
  const said = (re: RegExp) => re.test(qn)
  const scored = cands.hits.map((r, rank) => {
    const name = r.name.toLowerCase()
    const seg = usdaWords(name.split(/,| with |\(/)[0]).map(sing)
    const all = usdaWords(name.replace(/\(.*?\)/g, '')).map(sing)
    let sc = -rank * 0.15 // keep Benchmark's order as the tie-breaker
    const extraSeg = seg.filter(w => !qset.has(w) && !FREE.has(w)).length
    const extraAll = all.filter(w => !qset.has(w) && !FREE.has(w)).length - extraSeg
    sc -= extraSeg * 4 + Math.min(extraAll, 6) * 1.2
    if (seg.includes(head)) sc += 6
    if (seg[seg.length - 1] === head) sc += 3
    if (seg.length && seg.every(w => qset.has(w) || FREE.has(w)) && qw.every(w => seg.includes(w) || all.includes(w))) sc += 8
    if (r.com && r.com.toLowerCase().split(/,\s*/).some(c => c === qn)) sc += 10
    const ln = (r.full || r.name).toLowerCase()
    if (qw.some(a => USDA_PREF[a] && USDA_PREF[a].test(ln))) sc += 6
    const bad = (name.match(BAD) || []).filter(b => !said(new RegExp('\\b' + b + '\\b'))).length
    sc -= bad * 6
    if (r.g === 'C') sc += 2
    if (r.ps) sc += 1
    return [sc, r] as [number, FoodRow]
  })
  scored.sort((a, b) => b[0] - a[0])
  const out = pinned.slice()
  for (const [, r] of scored) { if (out.length >= max) break; if (!out.some(f => f.name === r.name)) out.push(usdaFood(r)) }
  return out
}

// usdaSearch, but returning rows (so bestFoods can rescore them)
function usdaSearchRows(rows: FoodRow[], q: string, max: number): FoodRow[] {
  const foods = usdaSearch(rows, q, max)
  return foods.map(f => rows[+f.id.slice(2)])
}
