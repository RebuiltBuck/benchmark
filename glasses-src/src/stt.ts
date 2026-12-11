// Deepgram live speech-to-text over a browser WebSocket.
// The G2 mic gives PCM s16le, 16 kHz, mono, which Deepgram takes as-is (encoding=linear16).
// Browsers can't set headers on a WebSocket, so the key goes in the subprotocol: ['token', KEY].

export interface SttSnapshot { finalText: string; interimText: string; finished: boolean }
export interface SttClient { sendPcm(chunk: Uint8Array): void; finish(): Promise<string>; cancel(): void }

// ?stt=ws://127.0.0.1:port lets a local stand-in server replace Deepgram while testing.
// Only this computer is allowed, so a link can never send your key somewhere else.
const testUrl = new URLSearchParams(location.search).get('stt') || ''
const URL_BASE = /^wss?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(testUrl) ? testUrl : 'wss://api.deepgram.com/v1/listen'
const PARAMS = {
  model: 'nova-3', language: 'en-US', encoding: 'linear16', sample_rate: '16000', channels: '1',
  interim_results: 'true', smart_format: 'true', punctuate: 'true', numerals: 'true',
  endpointing: '400', utterance_end_ms: '1500', vad_events: 'true',
}
// Food words Deepgram tends to mishear; nova-3 accepts up to ~100 keyterms
const KEYTERMS = ['oatmeal', 'quinoa', 'Greek yogurt', 'cottage cheese', 'whey protein', 'scoop', 'Chipotle', 'burrito bowl', 'TGI Fridays', 'McDonald\'s', 'Big Mac', 'Chick-fil-A', 'Gatorade', 'protein shake']

export function startStt(
  apiKey: string,
  onSnapshot: (s: SttSnapshot) => void,
  onUtteranceEnd: () => void,
  onError: (msg: string) => void,
): SttClient {
  const qs = new URLSearchParams(PARAMS)
  for (const k of KEYTERMS) qs.append('keyterm', k)
  const ws = new WebSocket(`${URL_BASE}?${qs}`, ['token', apiKey])
  ws.binaryType = 'arraybuffer'
  let finalText = '', interim = '', open = false, closed = false, done = false
  const pending: Uint8Array[] = []
  let resolveFinish: ((t: string) => void) | null = null
  const keepAlive = window.setInterval(() => { if (open && !closed) try { ws.send(JSON.stringify({ type: 'KeepAlive' })) } catch { /* ignore */ } }, 5000)

  const emit = (finished = false) => onSnapshot({ finalText, interimText: interim, finished })
  const end = () => {
    if (closed) return
    closed = true; clearInterval(keepAlive)
    const text = (finalText + ' ' + interim).replace(/\s+/g, ' ').trim()
    interim = ''
    emit(true)
    resolveFinish?.(text); resolveFinish = null
  }

  ws.onopen = () => { open = true; for (const c of pending.splice(0)) ws.send(c) }
  ws.onmessage = ev => {
    if (typeof ev.data !== 'string') return
    let m: any
    try { m = JSON.parse(ev.data) } catch { return }
    if (m.type === 'Results') {
      const t: string = m.channel?.alternatives?.[0]?.transcript || ''
      if (m.is_final) { if (t) finalText = (finalText + ' ' + t).trim(); interim = '' }
      else interim = t
      emit()
    } else if (m.type === 'UtteranceEnd') {
      if (finalText) onUtteranceEnd()
    } else if (m.type === 'Error' || m.err_code) {
      onError(m.description || m.err_msg || 'Speech service error')
    }
  }
  ws.onerror = () => { if (!open) onError('Could not reach Deepgram. Check the API key and your connection.') }
  ws.onclose = ev => {
    if (!open && !done && ev.code !== 1000) onError(ev.code === 1008 || ev.code === 4001 ? 'Deepgram rejected the API key.' : `Speech service closed (${ev.code}).`)
    end()
  }

  return {
    sendPcm(chunk) {
      if (closed || done) return
      // copy: the bridge may reuse the buffer
      const c = new Uint8Array(chunk)
      if (open) ws.send(c); else if (pending.length < 100) pending.push(c)
    },
    finish() {
      done = true
      return new Promise<string>(resolve => {
        if (closed) { resolve((finalText + ' ' + interim).trim()); return }
        resolveFinish = resolve
        // CloseStream flushes the last words, then Deepgram closes the socket
        try { if (open) ws.send(JSON.stringify({ type: 'CloseStream' })); else ws.close() } catch { end() }
        window.setTimeout(() => { try { ws.close() } catch { /* ignore */ } end() }, 2500)
      })
    },
    cancel() { done = true; try { ws.close() } catch { /* ignore */ } closed = true; clearInterval(keepAlive) },
  }
}
