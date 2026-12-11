// Phone screen (inside the Even app). Mirrors the glasses and holds setup + the Benchmark hand-off.
import { app } from './app'
import { store, payload } from './store'
import { pushQueue, testKey, sync } from './sync'
import { amountLabel, draftTotals, itemTotal, shortName, dayKey, type Entry } from './entries'
import { MEAL_NAMES, type Meal } from './parse'

const $ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector(s) as T | null
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const n0 = (v: number) => Math.round(v).toLocaleString('en-US')

let showKey = false
let showSync = false
let syncMsg = ''
let copyFallback = ''
let typed = ''

export function mountUi() {
  injectStyles()
  const root = $('#app')!
  root.addEventListener('click', onClick)
  root.addEventListener('input', ev => { const t = ev.target as HTMLInputElement; if (t.id === 'typed') typed = t.value })
  root.addEventListener('keydown', ev => { const t = ev.target as HTMLInputElement; if (t.id === 'typed' && (ev as KeyboardEvent).key === 'Enter') { ev.preventDefault(); lookUpTyped() } })
  root.addEventListener('change', ev => {
    const t = ev.target as HTMLSelectElement
    if (t.dataset.act === 'swap') app.swapItem(Number(t.dataset.i), Number(t.value))
  })
  app.on(render)
  render()
}

function lookUpTyped() {
  const v = typed.trim(); if (!v) return
  typed = ''; app.handleHeard(v)
}

async function onClick(ev: Event) {
  const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-act]')
  if (!el || el.tagName === 'SELECT') return
  const act = el.dataset.act!, i = Number(el.dataset.i)
  switch (act) {
    case 'listen': app.startListening(); break
    case 'stop': app.stopListening(); break
    case 'cancel-listen': app.cancelListening(); app.set({ s: 'home' }); break
    case 'typed': lookUpTyped(); break
    case 'log': app.logDraft(); break
    case 'again': app.startListening(); break
    case 'home': app.set({ s: 'home' }); break
    case 'meal': app.setMeal(el.dataset.m as Meal); break
    case 'more': app.stepItem(i, 1); break
    case 'less': app.stepItem(i, -1); break
    case 'del': app.removeItem(i); break
    case 'q-del': await store.remove(el.dataset.id!); render(); break
    case 'copy': await copyForBenchmark(); break
    case 'clear':
      if (confirm('Clear the list? Only do this after the meals are in Benchmark.')) { await store.clear(); copyFallback = ''; render() }
      break
    case 'key-edit': showKey = true; render(); break
    case 'key-save': {
      const v = ($('#dgkey') as HTMLInputElement | null)?.value || ''
      await store.saveKey(v); showKey = !store.apiKey; render(); break
    }
    case 'close-fallback': copyFallback = ''; render(); break
    case 'sync-edit': showSync = true; syncMsg = ''; render(); break
    case 'sync-save': {
      const v = (($('#synckey') as HTMLInputElement | null)?.value || '').trim()
      if (!v) { await store.saveSyncKey(''); showSync = false; syncMsg = ''; render(); break }
      syncMsg = 'Checking...'; render()
      const r = await testKey(v)
      if (r === 'badkey') { syncMsg = "That key doesn't match the mailbox. Check for typos."; render(); break }
      await store.saveSyncKey(v); showSync = false
      syncMsg = r === 'ok' ? '' : "Saved. The mailbox didn't answer just now, so it will try again later."
      await pushQueue(); render(); break
    }
    case 'send-now': await pushQueue(); render(); toast(sync.status === 'ok' ? 'Sent to Benchmark' : sync.status === 'badkey' ? 'The sync key was refused' : "Couldn't reach the mailbox. It will try again."); break
  }
}

async function copyForBenchmark() {
  if (!store.queue.length) return
  const text = payload(store.queue)
  let ok = false
  try { await navigator.clipboard.writeText(text); ok = true } catch { /* WebView may block it */ }
  if (!ok) {
    try { const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove() } catch { /* ignore */ }
  }
  await store.markCopied()
  copyFallback = ok ? '' : text
  render()
  toast(ok ? 'Copied. In Benchmark: Food, then From glasses.' : 'Copy the text below, then in Benchmark: Food, then From glasses.')
}

let toastT = 0
function toast(msg: string) {
  let t = $('#toast')
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t) }
  t.textContent = msg; t.classList.add('show')
  clearTimeout(toastT); toastT = window.setTimeout(() => t!.classList.remove('show'), 3200)
}

function render() {
  const root = $('#app'); if (!root) return
  const focus = document.activeElement as HTMLInputElement | null
  const keepTyped = focus?.id === 'typed'
  root.innerHTML = `
    <header class="top">
      <div><div class="brand">BENCHMARK</div><div class="sub">Food log for your glasses</div></div>
      <span class="chip ${app.bridge ? 'ok' : ''}">${app.bridge ? 'Glasses app' : 'Preview'}</span>
    </header>
    ${!store.apiKey || showKey ? setupCard() : ''}
    ${nowCard()}
    ${syncCard()}
    ${queueCard()}
    ${store.apiKey && !showKey ? `<button class="link center" data-act="key-edit">Change speech key</button>` : ''}
  `
  if (keepTyped) { const t = $('#typed') as HTMLInputElement | null; if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length) } }
}

function syncCard() {
  if (store.syncKey && !showSync) {
    const t = store.sentToday, today = dayKey(Date.now())
    const note = sync.status === 'badkey' ? '<p class="small warn">The mailbox refused the key. Tap Change key and paste it again.</p>'
      : sync.status === 'offline' ? '<p class="small muted">Couldn\'t reach the mailbox just now. Meals wait here and send on their own later.</p>' : ''
    return `<section class="card"><h2>Automatic sync <span class="on">On</span></h2>
      <p class="muted">Logged meals go straight to Benchmark. They show up the next time you open it.${t.day === today && t.n ? ` Sent today: ${t.n}.` : ''}</p>${note}
      <button class="link" data-act="sync-edit">Change key</button></section>`
  }
  return `<section class="card"><h2>Automatic sync</h2>
    <p class="muted">Paste the sync key here and in Benchmark (Food, then From glasses) so meals move over by themselves.</p>
    <label class="lbl" for="synckey">Sync key</label>
    <input id="synckey" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste sync key" value="${esc(store.syncKey)}">
    ${syncMsg ? `<p class="small muted">${esc(syncMsg)}</p>` : ''}
    <button class="btn red" data-act="sync-save" style="width:100%;margin-top:10px">Save sync key</button>
  </section>`
}

function setupCard() {
  return `<section class="card">
    <h2>One-time setup</h2>
    <p class="muted">The glasses send your voice to Deepgram to turn it into text. Make a free account at <b>console.deepgram.com</b>, create an API key, and paste it here. It stays in the Even app on this phone.</p>
    <label class="lbl" for="dgkey">Deepgram API key</label>
    <input id="dgkey" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste key" value="${esc(store.apiKey)}">
    <button class="btn red" data-act="key-save">Save key</button>
  </section>`
}

function nowCard() {
  const st = app.state
  switch (st.s) {
    case 'home':
      return `<section class="card">
        <button class="btn red big" data-act="listen" ${store.apiKey ? '' : 'disabled'}>Log a meal</button>
        <p class="muted center">Or tap the side of your glasses or your ring and say it.</p>
        <div class="row"><input id="typed" placeholder="Type it instead, like 2 eggs and toast" value="${esc(typed)}"><button class="btn" data-act="typed">Look up</button></div>
      </section>`
    case 'listen':
      return `<section class="card">
        <div class="live"><span class="dot"></span> Listening for ${esc(MEAL_NAMES[st.meal].toLowerCase())}</div>
        <p class="heard">${esc(st.final)} <span class="muted">${esc(st.interim)}</span></p>
        <div class="row"><button class="btn red" data-act="stop">Done</button><button class="btn" data-act="cancel-listen">Cancel</button></div>
      </section>`
    case 'thinking':
      return `<section class="card"><p class="muted">Looking up foods for</p><p class="heard">"${esc(st.heard)}"</p></section>`
    case 'review': case 'item': {
      const d = st.draft, t = draftTotals(d)
      const focusI = st.s === 'item' ? st.index : -1
      const ok = d.items.some(i => i.pick >= 0)
      return `<section class="card">
        <div class="meals">${(['b', 'l', 'd', 's'] as Meal[]).map(m => `<button class="pill ${d.meal === m ? 'on' : ''}" data-act="meal" data-m="${m}">${MEAL_NAMES[m]}</button>`).join('')}</div>
        ${d.day !== dayKey(Date.now()) ? `<p class="muted">For ${esc(new Date(d.day + 'T12:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }))}</p>` : ''}
        <div class="total"><b>${n0(t.cal)}</b> cal <span class="muted">· ${n0(t.p)} g protein · ${n0(t.c)} g carbs · ${n0(t.f)} g fat</span></div>
        <ul class="items">${d.items.map((it, i) => it.pick < 0
          ? `<li class="${i === focusI ? 'focus' : ''}"><div class="nm">"${esc(it.piece.food)}" <span class="muted">isn't in the food list</span></div><button class="x" data-act="del" data-i="${i}" aria-label="Remove">×</button></li>`
          : `<li class="${i === focusI ? 'focus' : ''}">
              <div class="nm"><select data-act="swap" data-i="${i}">${it.matches.map((m, j) => `<option value="${j}" ${j === it.pick ? 'selected' : ''}>${esc(shortName(m.name, 44))}</option>`).join('')}</select>
              <div class="muted small">${esc(amountLabel(it))}${it.approx ? ' (guess)' : ''} · ${n0(itemTotal(it, 'cal'))} cal · ${n0(itemTotal(it, 'p'))} g protein</div></div>
              <div class="step"><button data-act="less" data-i="${i}" aria-label="Less">−</button><button data-act="more" data-i="${i}" aria-label="More">+</button></div>
              <button class="x" data-act="del" data-i="${i}" aria-label="Remove">×</button>
            </li>`).join('')}</ul>
        <p class="muted small">Heard: "${esc(d.heard)}"</p>
        <div class="row">${ok ? `<button class="btn red" data-act="log">Log it</button>` : ''}<button class="btn" data-act="again">Say it again</button><button class="btn ghost" data-act="home">Cancel</button></div>
      </section>`
    }
    case 'done':
      return `<section class="card"><h2>Logged ${n0(st.cal)} cal</h2><p class="muted">${st.n} item${st.n === 1 ? '' : 's'} added to ${esc(MEAL_NAMES[st.meal].toLowerCase())}. ${st.sent === true ? 'Sent to Benchmark. They show up next time you open it.' : st.sent === null ? 'Sending to Benchmark...' : store.syncKey ? "Couldn't send yet. They'll go automatically later." : "They'll go into Benchmark when you copy them below."}</p><button class="btn" data-act="home">Log another</button></section>`
    case 'message':
      return `<section class="card"><h2>${esc(st.title)}</h2><p class="muted">${esc(st.body).replace(/\n/g, ' ')}</p><button class="btn" data-act="home">OK</button></section>`
  }
}

function queueCard() {
  const q = store.queue
  if (!q.length) return store.syncKey ? '' : `<section class="card"><h2>Waiting for Benchmark</h2><p class="muted">Nothing yet. Meals you log on the glasses show up here until you move them into Benchmark.</p></section>`
  const groups = new Map<string, Entry[]>()
  for (const e of q) { const k = `${e.day}|${e.meal}`; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(e) }
  const today = dayKey(Date.now())
  const dayName = (d: string) => d === today ? 'Today' : new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  const total = q.reduce((s, e) => s + (e.cal || 0) * e.qty, 0)
  return `<section class="card">
    <h2>Waiting for Benchmark <span class="count">${q.length}</span></h2>
    ${[...groups.entries()].sort().map(([k, es]) => {
      const [d, m] = k.split('|')
      return `<div class="grp"><div class="gh">${esc(dayName(d))} · ${esc(MEAL_NAMES[m as Meal])}</div>
        <ul class="q">${es.map(e => `<li><span>${esc(shortName(e.name, 36))} <span class="muted small">× ${e.qty}</span></span><span class="r">${n0((e.cal || 0) * e.qty)}<button class="x" data-act="q-del" data-id="${esc(e.id)}" aria-label="Remove">×</button></span></li>`).join('')}</ul></div>`
    }).join('')}
    <div class="total small muted">${n0(total)} cal in all</div>
    ${store.syncKey ? `<button class="btn red big" data-act="send-now">Send now</button><p class="small muted">Or copy them by hand:</p><button class="btn" data-act="copy">Copy for Benchmark</button>` : `<button class="btn red big" data-act="copy">Copy for Benchmark</button>`}
    <ol class="steps"><li>Tap <b>Copy for Benchmark</b>.</li><li>Open Benchmark, go to <b>Food</b>, tap <b>From glasses</b>.</li><li>Come back and tap <b>Clear list</b>.</li></ol>
    ${store.copiedAt ? `<p class="muted small">Last copied ${esc(new Date(store.copiedAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}. Benchmark skips anything it already has, so copying twice is safe.</p>` : ''}
    ${copyFallback ? `<div class="fallback"><p class="small">Copying was blocked here. Press and hold, choose Select All, then Copy:</p><textarea readonly rows="4">${esc(copyFallback)}</textarea><button class="link" data-act="close-fallback">Hide</button></div>` : ''}
    <button class="btn ghost" data-act="clear">Clear list</button>
  </section>`
}

function injectStyles() {
  const css = `
  :root { color-scheme: dark; --bg:#050505; --card:#121212; --line:#262626; --text:#f5f5f5; --muted:#9a9a9a; --red:#e5292f; }
  * { box-sizing: border-box; }
  html, body { margin:0; background:var(--bg); color:var(--text); font:17px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
    -webkit-text-size-adjust:100%; touch-action:manipulation; overscroll-behavior:none; }
  #app { max-width:560px; margin:0 auto; padding:18px 16px 40px; }
  .top { display:flex; align-items:center; justify-content:space-between; margin:4px 2px 16px; }
  .brand { font-weight:800; letter-spacing:.14em; font-size:15px; } .brand::after { content:''; display:inline-block; width:7px; height:7px; background:var(--red); border-radius:50%; margin-left:6px; vertical-align:middle; }
  .sub { color:var(--muted); font-size:14px; }
  .chip { font-size:12px; padding:4px 10px; border:1px solid var(--line); border-radius:999px; color:var(--muted); }
  .chip.ok { color:#fff; border-color:#3a3a3a; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:18px; padding:16px; margin-bottom:14px; }
  h2 { font-size:18px; margin:0 0 8px; display:flex; align-items:center; gap:8px; }
  .count { background:var(--red); color:#fff; font-size:13px; border-radius:999px; padding:1px 8px; }
  p { margin:6px 0 10px; } .muted { color:var(--muted); } .small { font-size:14px; } .center { text-align:center; }
  .btn { appearance:none; border:1px solid #333; background:#1d1d1d; color:var(--text); font:inherit; font-weight:600; border-radius:12px; padding:11px 16px; cursor:pointer; }
  .btn.red { background:var(--red); border-color:var(--red); color:#fff; }
  .btn.big { width:100%; padding:15px; font-size:18px; margin:4px 0 6px; }
  .btn.ghost { background:transparent; } .btn[disabled] { opacity:.4; }
  .link { background:none; border:0; color:var(--muted); font:inherit; text-decoration:underline; padding:6px; cursor:pointer; } .link.center { display:block; margin:0 auto; }
  .row { display:flex; gap:8px; flex-wrap:wrap; margin-top:8px; } .row input { flex:1; min-width:0; }
  input, textarea, select { font:inherit; color:var(--text); background:#0b0b0b; border:1px solid #333; border-radius:12px; padding:11px 12px; width:100%; }
  textarea { font-size:13px; } .lbl { display:block; font-size:14px; color:var(--muted); margin:10px 0 6px; }
  #dgkey + .btn { margin-top:10px; width:100%; }
  .live { display:flex; align-items:center; gap:8px; font-weight:700; } .dot { width:10px; height:10px; border-radius:50%; background:var(--red); animation:p 1s infinite; }
  @keyframes p { 50% { opacity:.3 } }
  .heard { font-size:20px; min-height:2.6em; }
  .meals { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px; }
  .pill { border:1px solid #333; background:transparent; color:var(--text); border-radius:999px; padding:6px 12px; font:inherit; font-size:14px; }
  .pill.on { background:#fff; color:#000; border-color:#fff; font-weight:700; }
  .total { margin:6px 0 10px; } .total b { font-size:24px; }
  ul.items, ul.q { list-style:none; margin:0; padding:0; }
  ul.items li { display:flex; align-items:center; gap:8px; padding:10px 0; border-top:1px solid var(--line); }
  ul.items li.focus { background:#1a0b0c; margin:0 -8px; padding:10px 8px; border-radius:10px; }
  .nm { flex:1; min-width:0; } .nm select { padding:6px 8px; font-weight:600; margin-bottom:4px; }
  .step { display:flex; gap:4px; } .step button { width:36px; height:36px; border-radius:10px; border:1px solid #333; background:#1d1d1d; color:#fff; font-size:20px; }
  .x { width:32px; height:32px; border-radius:50%; border:0; background:transparent; color:var(--muted); font-size:22px; line-height:1; cursor:pointer; }
  .grp { margin:8px 0; } .gh { font-size:14px; font-weight:700; color:var(--muted); text-transform:uppercase; letter-spacing:.06em; margin:10px 0 4px; }
  ul.q li { display:flex; justify-content:space-between; align-items:center; padding:6px 0; border-top:1px solid var(--line); }
  ul.q .r { display:flex; align-items:center; gap:2px; white-space:nowrap; }
  .steps { margin:8px 0 6px; padding-left:22px; color:var(--muted); font-size:15px; } .steps b { color:var(--text); }
  .on { background:#1f3d22; color:#7be08a; font-size:12px; border-radius:999px; padding:2px 8px; }
  .warn { color:#ff8a80; }
  .fallback { border:1px dashed #444; border-radius:12px; padding:10px; margin:10px 0; }
  #toast { position:fixed; left:50%; bottom:24px; transform:translateX(-50%) translateY(20px); background:#fff; color:#000; padding:10px 16px; border-radius:12px; font-size:15px; opacity:0; transition:.2s; max-width:90vw; text-align:center; z-index:9; }
  #toast.show { opacity:1; transform:translateX(-50%) translateY(0); }
  `
  const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style)
}
