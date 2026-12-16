import { type EvenAppBridge, waitForEvenAppBridge, OsEventTypeList } from '@evenrealities/even_hub_sdk'
import { app } from './app'
import { store, useBridge } from './store'
import { mountUi } from './ui'
import { pushQueue, pullMyFoods } from './sync'
import { pollActive } from './gym'

// A single tap has eventType 0, which protobuf leaves out: undefined inside an envelope means CLICK.
function typeOf(env?: { eventType?: OsEventTypeList }): OsEventTypeList | null {
  if (!env) return null
  return env.eventType ?? OsEventTypeList.CLICK_EVENT
}

async function getBridge(): Promise<EvenAppBridge | null> {
  const w = window as any
  // In a plain browser there is no Even app; don't wait forever.
  const timeout = new Promise<null>(r => setTimeout(() => r(null), w.flutter_inappwebview ? 8000 : 1500))
  return Promise.race([waitForEvenAppBridge().catch(() => null), timeout])
}

async function start() {
  const bridge = await getBridge()
  app.bridge = bridge
  useBridge(bridge)
  await store.load()
  mountUi()
  app.loadFoods().catch(() => {})
  pullMyFoods()
  pushQueue().then(() => app.emit())
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pushQueue().then(() => app.emit()) })
  app.render()
  // Gym mode: check for a workout in Benchmark every 5 s; tick the rest timer every second.
  const poll = () => pollActive().then(changed => { if (changed && app.state.s === 'home') app.render(); app.emit() })
  poll(); setInterval(poll, 5000)
  setInterval(() => app.gymTick(), 1000)
  // ?say=... runs a phrase as if it were spoken (testing without a mic)
  const say = new URLSearchParams(location.search).get('say')
  if (say) app.handleHeard(say)
  if (!bridge) return

  let lastTap = 0
  bridge.onEvenHubEvent(event => {
    const pcm = event.audioEvent?.audioPcm
    if (pcm) { app.stt?.sendPcm(pcm); return }
    if (event.menuItemClickEvent) return

    const sys = typeOf(event.sysEvent), txt = typeOf(event.textEvent), lst = typeOf(event.listEvent)
    const any = (t: OsEventTypeList) => sys === t || txt === t || lst === t
    if (any(OsEventTypeList.SYSTEM_EXIT_EVENT) || any(OsEventTypeList.ABNORMAL_EXIT_EVENT)) { app.cancelListening(); return }
    if (any(OsEventTypeList.FOREGROUND_ENTER_EVENT)) { app.render(); pullMyFoods(); pushQueue().then(() => app.emit()); return }
    if (any(OsEventTypeList.DOUBLE_CLICK_EVENT)) { app.onDoubleTap(); return }
    if (any(OsEventTypeList.LONG_PRESS_EVENT)) { app.onLongPress(); return }
    if (any(OsEventTypeList.LONG_PRESS_RELEASE_EVENT)) return
    if (any(OsEventTypeList.CLICK_EVENT)) {
      const now = Date.now(); if (now - lastTap < 250) return; lastTap = now // one tap can arrive in two envelopes
      let idx: number | null = null
      if (event.listEvent) {
        idx = event.listEvent.currentSelectItemIndex ?? 0
        const name = event.listEvent.currentSelectItemName
        const sc = app.state.s === 'review' ? app.reviewItems(app.state.draft) : app.state.s === 'item' ? app.itemOptions(app.state.draft.items[app.state.index]) : null
        if (name && sc) { const j = sc.findIndex(s => s.slice(0, 40) === name.slice(0, 40)); if (j >= 0) idx = j }
      }
      app.onTap(idx)
    }
  })
  bridge.onDeviceStatusChanged?.(s => { app.glassesConnected = !!s && (s as any).connectType === 'connected'; app.emit() })
}

start()
