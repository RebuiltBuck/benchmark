import { readFileSync } from 'node:fs'
import { usdaParse } from '../src/foods'
import { buildDraft, amountLabel, shortName, itemTotal, draftTotals } from '../src/entries'
const rows = usdaParse(readFileSync(new URL('../test-foods.txt', import.meta.url), 'utf8'))
const tests = process.argv.slice(2).length ? process.argv.slice(2) : [
  'two scrambled eggs and a slice of toast',
  'I had 6 ounces of chicken breast with a cup of white rice for lunch',
  'a banana',
  'a protein shake with two scoops of whey protein and a cup of milk',
  'big mac and a large fries from mcdonalds',
  'a bowl of oatmeal with a tablespoon of peanut butter',
  'grilled chicken salad with ranch',
  'two slices of pepperoni pizza and a can of coke',
  'half a cup of cottage cheese',
  'a 16 oz coffee with a splash of milk',
  'mac and cheese',
  'for dinner I had a steak, a baked potato, and some broccoli',
  'yesterday I had a turkey sandwich',
  '200 grams of greek yogurt',
  'three strips of bacon and two eggs over easy',
  'an apple and a handful of almonds',
  'a chicken burrito',
  'one and a half cups of pasta with marinara',
  'a large chicken breast',
  'a cheeseburger',
  'a glass of orange juice',
  'a slice of cheese',
]
for (const t of tests) {
  const d = buildDraft(rows, t, new Date('2026-12-11T12:30:00'))
  const tot = draftTotals(d)
  console.log(`\n"${t}"  -> ${d.day} ${d.meal}  total ${Math.round(tot.cal)} cal ${Math.round(tot.p)}p`)
  for (const it of d.items) {
    if (it.pick < 0) { console.log(`   ? ${it.piece.food} (no match)`); continue }
    const f = it.matches[it.pick]
    console.log(`   [${it.piece.qty} ${it.piece.unit||'-'} ${it.piece.size||''} | ${it.piece.food}] => ${amountLabel(it)} ${shortName(f.name)} | serv="${it.serv}" qty=${it.qty} ${Math.round(itemTotal(it,'cal'))} cal${it.approx?' ~':''}   <${f.name}>`)
  }
}
