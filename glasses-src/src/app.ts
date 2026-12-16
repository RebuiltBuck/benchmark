// The app's brain: one state, driven by the glasses (temple/ring taps) and the phone screen alike.
import { type EvenAppBridge, AudioInputSource } from '@evenrealities/even_hub_sdk'
import { type FoodRow, usdaParse } from './foods'
import {
  type Draft, type DraftItem, buildDraft, draftTotals, itemFacts, itemTotal, makeItem, toEntries, amountLabel, shortName, mealGuess, dayKey,
} from './entries'
import { MEAL_NAMES, type Meal } from './parse'
import { startStt, type SttClient } from './stt'
import { store } from './store'
import { pushQueue } from './sync'
import * as G from './glasses'
import { gym, gymScreen, gymDetail, nextSet, saveActive, markLocalChange, DETAIL_MS } from './gym'

export type State =
  | { s: 'home' }
  | { s: 'listen'; final: string; interim: string; meal: Meal }
  | { s: 'thinking'; heard: string }
  | { s: 'review'; draft: Draft }
  | { s: 'item'; draft: Draft; index: number }
  | { s: 'done'; cal: number; p: number; meal: Meal; n: number; sent: boolean | null }
  | { s: 'message'; title: string; body: string }

// ./ = inside the Even Hub package, ../ = next to Benchmark on GitHub Pages
const FOOD_URLS = ['./foods-usda.txt', '../foods-usda.txt', 'https://rebuiltbuck.github.io/benchmark/foods-usda.txt']

export const app = {
  bridge: null as EvenAppBridge | null,
  state: { s: 'home' } as State,
  rows: null as FoodRow[] | null,
  rowsP: null as Promise<FoodRow[]> | null,
  stt: null as SttClient | null,
  listeners: new Set<() => void>(),
  timers: { silence: 0, max: 0, back: 0, noSpeech: 0 },
  glassesConnected: false,
  lastError: '',

  on(fn: () => void) { this.listeners.add(fn) },
  emit() { for (const fn of this.listeners) fn() },

  loadFoods(): Promise<FoodRow[]> {
    if (this.rows) return Promise.resolve(this.rows)
    if (!this.rowsP) this.rowsP = (async () => {
      let lastErr: unknown
      for (const u of FOOD_URLS) {
        try {
          const r = await fetch(u, { cache: 'force-cache' })
          if (!r.ok) throw new Error(String(r.status))
          const txt = await r.text()
          if (!txt.includes('|')) throw new Error('bad file')
          this.rows = usdaParse(txt)
          return this.rows
        } catch (e) { lastErr = e }
      }
      this.rowsP = null
      throw lastErr
    })()
    return this.rowsP
  },

  set(st: State) {
    this.state = st
    clearTimeout(this.timers.back)
    this.render()
    this.emit()
  },

  // ---------- glasses rendering ----------
  render() {
    const st = this.state, b = this.bridge
    switch (st.s) {
      case 'home': {
        if (gym.active) { G.show(b, { kind: 'text', body: this.gymText() }); break }
        store.rollDay()
        const t = store.today, n = store.queue.length
        const lines = ['BENCHMARK  -  FOOD LOG', '', `Tap to log ${MEAL_NAMES[mealGuess()].toLowerCase()}`, '']
        if (t.n) lines.push(`Today: ${Math.round(t.cal).toLocaleString('en-US')} cal  -  ${Math.round(t.p)} g protein`)
        if (n) lines.push(`${n} item${n === 1 ? '' : 's'} waiting for Benchmark`)
        else lines.push(store.syncKey ? 'Sends to Benchmark automatically' : 'Nothing waiting for Benchmark')
        lines.push('', 'Double-tap to close')
        G.show(b, { kind: 'text', body: lines.join('\n') })
        break
      }
      case 'listen':
        G.show(b, { kind: 'text', body: this.listenText(st) })
        break
      case 'thinking':
        G.show(b, { kind: 'text', body: `Looking up foods...\n\n"${G.fit(st.heard, 200)}"` })
        break
      case 'review': G.show(b, { kind: 'list', head: this.reviewHead(st.draft), items: this.reviewItems(st.draft) }); break
      case 'item': G.show(b, { kind: 'list', head: this.itemHead(st.draft.items[st.index]), items: this.itemOptions(st.draft.items[st.index]) }); break
      case 'done':
        {
          const tail = st.sent === true ? 'Sent to Benchmark. It shows up next\ntime you open Benchmark.'
            : st.sent === null ? 'Sending to Benchmark...'
            : store.syncKey ? "Couldn't reach Benchmark's mailbox.\nIt will try again next time."
            : "When you're ready, open this app on your phone\nand tap Copy for Benchmark."
          G.show(b, { kind: 'text', body: `Logged ${Math.round(st.cal).toLocaleString('en-US')} cal to ${MEAL_NAMES[st.meal]}\n${Math.round(st.p)} g protein  -  ${st.n} item${st.n === 1 ? '' : 's'}\n\n${tail}` })
        }
        this.timers.back = window.setTimeout(() => { if (this.state.s === 'done') this.set({ s: 'home' }) }, 4000)
        break
      case 'message':
        G.show(b, { kind: 'text', body: `${st.title}\n\n${st.body}\n\nTap to go back` })
        break
    }
  },

  gymText() {
    if (!gym.active) return ''
    return gym.view === 'detail' ? gymDetail(gym.active) : gymScreen(gym.active)
  },
  // Called every second: keeps the rest timer and clock moving without rebuilding the page.
  // The hold view closes itself after DETAIL_MS.
  gymTick() {
    if (this.state.s !== 'home' || !gym.active) return
    if (gym.view === 'detail' && Date.now() >= gym.detailUntil) { gym.view = 'home'; this.render(); return }
    G.setText(this.bridge, 'main', this.gymText())
  },

  // Tap during a workout: mark the next set done, start the rest timer, save it.
  async completeSet() {
    const a = gym.active
    if (!a) return
    const next = nextSet(a)
    if (!next) { this.render(); return }
    gym.active = next
    markLocalChange()
    this.render()
    this.emit()
    await saveActive(next)
  },

  // Hold during a workout: show the whole workout for a few seconds.
  onLongPress() {
    if (this.state.s !== 'home' || !gym.active) return
    gym.view = 'detail'
    gym.detailUntil = Date.now() + DETAIL_MS
    this.render()
  },

  listenText(st: { final: string; interim: string; meal: Meal }) {
    const said = (st.final + ' ' + st.interim).trim()
    const tail = said.length > 170 ? '...' + said.slice(-170) : said
    return `LISTENING  -  ${MEAL_NAMES[st.meal]}\n\n${tail ? tail : 'Say what you ate, like\n"two eggs and a slice of toast"'}\n\nTap when done  -  double-tap to cancel`
  },
  reviewHead(d: Draft) {
    const t = draftTotals(d)
    const day = d.day === dayKey(Date.now()) ? '' : '  -  yesterday'
    return `${MEAL_NAMES[d.meal]}${day}  -  ${Math.round(t.cal).toLocaleString('en-US')} cal  -  ${Math.round(t.p)} g protein`
  },
  reviewItems(d: Draft): string[] {
    const ok = d.items.some(it => it.pick >= 0)
    const items = [ok ? 'Log it' : 'Nothing matched - say it again']
    for (const it of d.items) items.push(this.itemLine(it))
    if (ok) items.push('Say it again')
    items.push('Cancel')
    return items
  },
  itemLine(it: DraftItem): string {
    if (it.pick < 0) return G.fit(`?  "${it.piece.food}" not found`)
    const cal = `${Math.round(itemTotal(it, 'cal'))}`
    const amt = amountLabel(it)
    const room = 58 - cal.length - amt.length - 3
    return `${amt} ${shortName(it.matches[it.pick].name, Math.max(12, room))}${it.approx ? '~' : ''}  ${cal}`
  },
  itemHead(it: DraftItem) {
    if (it.pick < 0) return `"${it.piece.food}" isn't in the food list\nRemove it, or say the meal again.`
    const f = itemFacts(it), q = it.qty
    const n = (k: 'p' | 'c' | 'f') => Math.round((f[k] || 0) * q)
    return `${amountLabel(it)} ${shortName(it.matches[it.pick].name, 34)}\n${Math.round(itemTotal(it, 'cal'))} cal  ${n('p')}p  ${n('c')}c  ${n('f')}f${it.approx ? '  (amount is a guess)' : ''}`
  },
  itemOptions(it: DraftItem): string[] {
    const o = ['Done']
    if (it.pick >= 0) o.push('More', 'Less')
    o.push('Remove')
    it.matches.forEach((m, i) => { if (i !== it.pick) o.push(`Use: ${shortName(m.name, 50)}`) })
    return o.slice(0, 20)
  },

  // ---------- actions ----------
  async startListening() {
    if (this.state.s === 'listen') return
    const testStt = /^wss?:\/\/(127\.0\.0\.1|localhost)/.test(new URLSearchParams(location.search).get('stt') || '')
    if (!store.apiKey && !testStt) {
      this.set({ s: 'message', title: 'One-time setup', body: 'Open this app on your phone and paste\na Deepgram key so the glasses can hear you.' })
      return
    }
    this.loadFoods().catch(() => {})
    const meal = mealGuess()
    this.set({ s: 'listen', final: '', interim: '', meal })
    this.lastError = ''
    let sawSpeech = false
    this.stt = startStt(store.apiKey || 'test',
      snap => {
        if (this.state.s !== 'listen') return
        if (snap.finalText || snap.interimText) sawSpeech = true
        this.state = { ...this.state, final: snap.finalText, interim: snap.interimText }
        clearTimeout(this.timers.silence)
        this.scheduleTranscript()
        this.emit()
      },
      () => { // pause after speech: wrap up shortly unless more words arrive
        clearTimeout(this.timers.silence)
        this.timers.silence = window.setTimeout(() => { if (this.state.s === 'listen') this.stopListening() }, 1200)
      },
      msg => { this.lastError = msg; if (this.state.s === 'listen') { this.cancelListening(); this.set({ s: 'message', title: "Couldn't listen", body: msg }) } },
    )
    this.timers.max = window.setTimeout(() => { if (this.state.s === 'listen') this.stopListening() }, 45000)
    this.timers.noSpeech = window.setTimeout(() => { if (this.state.s === 'listen' && !sawSpeech) this.stopListening() }, 12000)
    if (this.bridge) {
      const ok = await this.bridge.audioControl(true, AudioInputSource.Glasses).catch(() => false)
      if (!ok) await this.bridge.audioControl(true, AudioInputSource.Phone).catch(() => false)
    }
  },

  transcriptTimer: 0,
  scheduleTranscript() {
    if (this.transcriptTimer) return
    this.transcriptTimer = window.setTimeout(() => {
      this.transcriptTimer = 0
      const st = this.state
      if (st.s === 'listen') G.setText(this.bridge, 'main', this.listenText(st))
    }, 150) // the glasses' Bluetooth link can't keep up with every word
  },

  micOff() {
    clearTimeout(this.timers.silence); clearTimeout(this.timers.max); clearTimeout(this.timers.noSpeech)
    this.bridge?.audioControl(false).catch(() => {})
  },

  cancelListening() { this.micOff(); this.stt?.cancel(); this.stt = null },

  async stopListening() {
    if (this.state.s !== 'listen') return
    this.micOff()
    const st = this.state
    const quick = (st.final + ' ' + st.interim).trim()
    this.set({ s: 'thinking', heard: quick || '...' })
    const heard = (await (this.stt?.finish() ?? Promise.resolve(quick))) || quick
    this.stt = null
    if (!heard) { this.set({ s: 'message', title: "Didn't catch that", body: 'Tap and try again, a little closer\nto the start of the sentence.' }); return }
    await this.handleHeard(heard)
  },

  async handleHeard(heard: string) {
    this.set({ s: 'thinking', heard })
    let rows: FoodRow[]
    try { rows = await this.loadFoods() } catch {
      this.set({ s: 'message', title: "Couldn't load the food list", body: 'Check the phone has internet, then try again.' }); return
    }
    const draft = buildDraft(rows, heard, new Date(), store.myFoods)
    if (!draft.items.length) { this.set({ s: 'message', title: "Didn't find any food in that", body: `Heard: "${G.fit(heard, 120)}"` }); return }
    this.set({ s: 'review', draft })
  },

  async logDraft() {
    const st = this.state
    if (st.s !== 'review') return
    const entries = toEntries(st.draft)
    if (!entries.length) return
    await store.add(entries)
    const t = draftTotals(st.draft)
    const auto = !!store.syncKey
    this.set({ s: 'done', cal: t.cal, p: t.p, meal: st.draft.meal, n: entries.length, sent: auto ? null : false })
    if (auto) {
      const ok = await pushQueue()
      const cur = this.state
      if (cur.s === 'done') this.set({ ...cur, sent: ok })
      else this.emit()
    }
  },

  setMeal(m: Meal) {
    const st = this.state
    if (st.s === 'review') this.set({ s: 'review', draft: { ...st.draft, meal: m } })
  },

  removeItem(index: number) {
    const st = this.state
    if (st.s !== 'review' && st.s !== 'item') return
    const items = st.draft.items.filter((_, i) => i !== index)
    this.set({ s: 'review', draft: { ...st.draft, items } })
  },

  stepItem(index: number, dir: 1 | -1, inPlace = false) {
    const st = this.state
    if (st.s !== 'review' && st.s !== 'item') return
    const it = st.draft.items[index]
    if (!it || it.pick < 0) return
    const step = it.serv === '1 g' ? 25 : /^1 (fl )?oz\b/.test(it.serv) ? 1 : it.qty < 2 ? 0.5 : 1
    const min = it.serv === '1 g' ? 5 : 0.25
    const qty = Math.max(min, Math.round((it.qty + dir * step) * 100) / 100)
    const items = st.draft.items.slice(); items[index] = { ...it, qty }
    const draft = { ...st.draft, items }
    if (inPlace && st.s === 'item') {
      // keep the list where it is on the glasses; only the header changes
      this.state = { s: 'item', draft, index }
      G.setText(this.bridge, 'head', this.itemHead(items[index]))
      this.emit()
    } else this.set(st.s === 'item' ? { s: 'item', draft, index } : { s: 'review', draft })
  },

  swapItem(index: number, pick: number) {
    const st = this.state
    if (st.s !== 'review' && st.s !== 'item') return
    const it = st.draft.items[index]
    const next = makeItem(it.piece, it.matches, pick)
    const items = st.draft.items.slice(); items[index] = next
    this.set({ s: 'item', draft: { ...st.draft, items }, index })
  },

  // ---------- glasses input ----------
  onTap(listIndex: number | null) {
    const st = this.state
    switch (st.s) {
      case 'home':
        if (gym.active && gym.view === 'detail') { gym.view = 'home'; this.render(); break }
        if (gym.active) { this.completeSet(); break }
        this.startListening()
        break
      case 'listen': this.stopListening(); break
      case 'done': case 'message': this.set({ s: 'home' }); break
      case 'review': {
        if (listIndex == null) return
        const n = st.draft.items.length
        if (listIndex === 0) { if (st.draft.items.some(i => i.pick >= 0)) this.logDraft(); else this.startListening() }
        else if (listIndex <= n) this.set({ s: 'item', draft: st.draft, index: listIndex - 1 })
        else {
          const label = this.reviewItems(st.draft)[listIndex]
          if (label === 'Say it again') this.startListening(); else this.set({ s: 'home' })
        }
        break
      }
      case 'item': {
        if (listIndex == null) return
        const label = this.itemOptions(st.draft.items[st.index])[listIndex] || ''
        if (label === 'Done') this.set({ s: 'review', draft: st.draft })
        else if (label === 'More') this.stepItem(st.index, 1, true)
        else if (label === 'Less') this.stepItem(st.index, -1, true)
        else if (label === 'Remove') this.removeItem(st.index)
        else if (label.startsWith('Use: ')) {
          const it = st.draft.items[st.index]
          const others = it.matches.map((_, i) => i).filter(i => i !== it.pick)
          const firstUse = this.itemOptions(it).findIndex(l => l.startsWith('Use: '))
          const pick = others[listIndex - firstUse]
          if (pick != null) this.swapItem(st.index, pick)
        }
        break
      }
    }
  },

  onDoubleTap() {
    const st = this.state
    switch (st.s) {
      case 'home': this.bridge?.shutDownPageContainer(1); break
      case 'listen': this.cancelListening(); this.set({ s: 'home' }); break
      case 'item': this.set({ s: 'review', draft: st.draft }); break
      default: this.set({ s: 'home' })
    }
  },
}
