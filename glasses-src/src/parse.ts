// Turns what Ken says ("two scrambled eggs, a slice of toast and 6 ounces of chicken")
// into food pieces with an amount and an optional unit.

export type Meal = 'b' | 'l' | 'd' | 's'
export const MEAL_NAMES: Record<Meal, string> = { b: 'Breakfast', l: 'Lunch', d: 'Dinner', s: 'Snacks' }

export interface Piece {
  said: string      // the words for this item, cleaned up
  food: string      // what to search for
  qty: number       // how many
  qtySaid: boolean  // true when an amount was spoken
  unit: string      // normalized unit ('' when none): g, oz, lb, cup, tbsp, tsp, slice, piece, scoop, ...
  size: string      // small | medium | large | ''
  join: string      // word that joined it to the piece before: 'with' | 'and' | ',' | ''
}

export interface Parsed { pieces: Piece[]; meal: Meal | null; dayOffset: number }

const NUM: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  half: 0.5, quarter: 0.25, couple: 2, few: 3, dozen: 12, double: 2, triple: 3, single: 1,
}

const UNITS: [RegExp, string][] = [
  [/^(g|gs|gram|grams|gm|gms)$/, 'g'],
  [/^(oz|ozs|ounce|ounces)$/, 'oz'],
  [/^(lb|lbs|pound|pounds)$/, 'lb'],
  [/^(cup|cups)$/, 'cup'],
  [/^(tbsp|tablespoon|tablespoons|tbs)$/, 'tbsp'],
  [/^(tsp|teaspoon|teaspoons)$/, 'tsp'],
  [/^(slice|slices)$/, 'slice'],
  [/^(piece|pieces|pc|pcs)$/, 'piece'],
  [/^(scoop|scoops)$/, 'scoop'],
  [/^(serving|servings|portion|portions)$/, 'serving'],
  [/^(bowl|bowls)$/, 'bowl'],
  [/^(plate|plates|plateful)$/, 'plate'],
  [/^(can|cans)$/, 'can'],
  [/^(bottle|bottles)$/, 'bottle'],
  [/^(glass|glasses)$/, 'glass'],
  [/^(handful|handfuls)$/, 'handful'],
  [/^(strip|strips)$/, 'strip'],
  [/^(stick|sticks)$/, 'stick'],
  [/^(bar|bars)$/, 'bar'],
  [/^(packet|packets|pack|packs|package|packages)$/, 'packet'],
  [/^(container|containers|cup-size)$/, 'container'],
  [/^(link|links)$/, 'link'],
  [/^(patty|patties)$/, 'patty'],
  [/^(fillet|fillets|filet|filets)$/, 'fillet'],
  [/^(splash|splashes|dash|drizzle)$/, 'splash'],
  [/^(shot|shots)$/, 'shot'],
  [/^(pint|pints)$/, 'pint'],
  [/^(fl|floz)$/, 'floz'],
]

// "X and Y" dishes that are one food, not two
const COMBOS = [
  'mac and cheese', 'macaroni and cheese', 'peanut butter and jelly', 'pb and j', 'half and half', 'salt and vinegar', 'sweet and sour',
  'cookies and cream', 'biscuits and gravy', 'biscuit and gravy', 'fish and chips', 'chicken and waffles', 'spaghetti and meatballs',
  'rice and beans', 'beans and rice', 'pork and beans', 'franks and beans', 'bacon egg and cheese', 'sausage egg and cheese', 'ham and cheese',
]

const FILLER = /\b(i|i've|ive|i'd|id|just|had|have|ate|eaten|eat|eating|got|grabbed|drank|drinking|having|also|then|um+|uh+|like|so|some|basically|today|this morning|this afternoon|this evening|tonight|for me|my|me|please|log|add|track|record|okay|ok|alright|for breakfast|for lunch|for dinner|for a snack|as a snack|for snack|for snacks|for dessert|at breakfast|at lunch|at dinner|yesterday|last night|from|at the|at)\b/g

function mealFrom(t: string): Meal | null {
  if (/\b(breakfast|brunch|this morning)\b/.test(t)) return 'b'
  if (/\blunch\b/.test(t)) return 'l'
  if (/\b(dinner|supper|last night|tonight)\b/.test(t)) return 'd'
  if (/\b(snack|snacks|dessert)\b/.test(t)) return 's'
  return null
}

function wordNum(w: string): number | null {
  if (/^\d+(\.\d+)?$/.test(w)) return parseFloat(w)
  if (/^\d+\/\d+$/.test(w)) { const [a, b] = w.split('/').map(Number); return b ? a / b : null }
  if (/^\d+-\d+$/.test(w)) { const [a, b] = w.split('-').map(Number); return (a + b) / 2 } // "2-3" -> 2.5
  return w in NUM ? NUM[w] : null
}

function unitOf(w: string): string | null {
  for (const [re, u] of UNITS) if (re.test(w)) return u
  return null
}

export function splitPieces(text: string): Parsed {
  let t = ' ' + text.toLowerCase()
    .replace(/[“”"]/g, '')
    .replace(/&/g, ' and ')
    .replace(/(\d),(\d{3})/g, '$1$2')
    .replace(/(\d)\s*(g|oz|lb|lbs)\b/g, '$1 $2')
    .replace(/\bpb ?& ?j\b|\bpbj\b/g, 'peanut butter and jelly')
    .replace(/\b(\w+) and a half\b/g, (m, n) => { const v = wordNum(n); return v != null ? String(v + 0.5) : m })
    .replace(/\ba half\b|\bhalf of an?\b|\bhalf an?\b/g, 'half')
    .replace(/\ba couple of\b|\ba couple\b/g, 'couple')
    .replace(/\ba few\b/g, 'few')
    .replace(/\ba dozen\b/g, 'dozen')
    .replace(/(?<!\d)\.|\.(?!\d)|[!?;:]+/g, ',') + ' '
  const meal = mealFrom(t)
  const dayOffset = /\b(yesterday|last night)\b/.test(t) ? -1 : 0

  // protect combo dishes
  for (const c of COMBOS) t = t.split(c).join(c.replace(/ and /g, '_n_'))

  t = t.replace(FILLER, ' ')
  const parts = t.split(/(,|\band then\b|\band\b|\bwith\b|\bplus\b|\balong with\b|\bon the side\b|\bside of\b|\bas well as\b|\bthen\b)/)
  const pieces: Piece[] = []
  let join = ''
  for (let pi = 0; pi < parts.length; pi++) {
    let raw = parts[pi]
    if (pi % 2 === 1) { if (raw.trim() === 'with' || raw.trim() === 'and') join = raw.trim(); else if (!join) join = ','; continue }
    raw = raw.replace(/_n_/g, ' and ').replace(/\s+/g, ' ').trim()
    if (!raw) continue
    const words = raw.split(' ').filter(w => !['of', 'the', 'a', 'an', 'some'].includes(w) || /^(a|an)$/.test(w))
    let qty = 1, qtySaid = false, unit = '', size = ''
    let i = 0
    // amount: "2", "two", "a", "half", "1.5", "2 1/2"
    const n0 = words[i] != null ? wordNum(words[i]) : null
    if (n0 != null) {
      qty = n0; qtySaid = !/^(a|an)$/.test(words[i]); i++
      const n1 = words[i] != null && /^\d+\/\d+$/.test(words[i]) ? wordNum(words[i]) : null
      if (n1 != null) { qty += n1; i++ }
      if (words[i] === 'half' && n0 === 1 && words[i - 1] === 'a') { qty = 0.5; qtySaid = true; i++ }
    }
    // size
    if (/^(small|medium|large|jumbo|extra-large|xl|regular|mini)$/.test(words[i] || '')) {
      size = ({ jumbo: 'large', 'extra-large': 'large', xl: 'large', regular: 'medium', mini: 'small' } as Record<string, string>)[words[i]] || words[i]
      i++
    }
    // unit (optionally followed by "of")
    // "a 16 oz coffee": the number after a/an is the real amount
    if (/^(a|an)$/.test(words[i - 1] || '') && /^\d/.test(words[i] || '') && unitOf(words[i + 1] || '')) { qty = wordNum(words[i]) || 1; qtySaid = true; i++ }
    const u = words[i] != null ? unitOf(words[i]) : null
    if (u) { unit = u; i++; if (words[i] === 'of') i++ }
    else if (words[i] === 'fl' && unitOf(words[i + 1] || '') === 'oz') { unit = 'floz'; i += 2 }
    // size after unit ("a cup of large ...") is rare; allow "a large slice"
    if (!size && /^(small|medium|large)$/.test(words[i] || '')) { size = words[i]; i++ }
    let food = words.slice(i).filter(w => !/^(of|a|an|the)$/.test(w)).join(' ').trim()
    // "6 ounce steak", "16 oz coffee"
    food = food.replace(/^(ounce|oz|gram|g)\b\s*/, '')
    if (!food) { continue }
    // "a coffee" style: unit-less with a leading count word that is really part of food (e.g., "one percent milk")
    food = food.replace(/^percent\b/, '1% ')
    pieces.push({ said: raw, food, qty: Math.max(0.05, qty), qtySaid, unit, size, join: pieces.length ? join : '' })
    join = ''
  }
  return { pieces, meal, dayOffset }
}
