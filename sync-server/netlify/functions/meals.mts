// Mailbox between the Benchmark Glasses app (Even G2) and Benchmark.
// POST /api/meals        { entries: [...] }   glasses drop off meals
// GET  /api/meals                             Benchmark picks them up
// POST /api/meals/ack    { ids: [...] }       Benchmark says it has them; they're deleted
// GET/POST /api/active   { active: {...}|null }  workout in progress, for the glasses gym mode
// GET/POST /api/foods    { foods: [...] }     Benchmark's My foods list, read by the glasses
// Every request needs  Authorization: Bearer <SYNC_KEY>.
import { getStore } from "@netlify/blobs"
import type { Config, Context } from "@netlify/functions"

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } })

function sameKey(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

const NUM_KEYS = ["qty", "cal", "p", "c", "f", "sug", "fib", "na", "satf", "chol", "at"]
function clean(e: any) {
  if (!e || typeof e.id !== "string" || !/^[\w-]{4,64}$/.test(e.id) || !/^\d{4}-\d{2}-\d{2}$/.test(e.day || "")) return null
  const out: Record<string, unknown> = {
    id: e.id, day: e.day, meal: ["b", "l", "d", "s"].includes(e.meal) ? e.meal : "s",
    name: String(e.name || "Food").slice(0, 120), serv: String(e.serv || "1 serving").slice(0, 80), via: "glasses",
  }
  for (const k of NUM_KEYS) { const v = Number(e[k]); if (e[k] != null && Number.isFinite(v)) out[k] = v }
  return out
}

const FOOD_KEYS = ["cal", "p", "c", "f", "sug", "fib", "na", "satf", "chol"]
function cleanFood(f: any) {
  if (!f || typeof f.name !== "string" || !f.name.trim()) return null
  const out: Record<string, unknown> = { name: f.name.trim().slice(0, 120), serv: String(f.serv || "1 serving").slice(0, 80) }
  for (const k of FOOD_KEYS) { const v = Number(f[k]); if (f[k] != null && Number.isFinite(v)) out[k] = v }
  return out
}

export default async (req: Request, context: Context) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS })
  const key = Netlify.env.get("SYNC_KEY") || ""
  const auth = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim()
  if (!key || !sameKey(auth, key)) return json({ error: "wrong key" }, 401)

  // Active workout: Benchmark posts the workout in progress, the glasses read it (gym mode).
  if (new URL(req.url).pathname.endsWith("/active")) {
    const gym = getStore({ name: "gym", consistency: "strong" })
    if (req.method === "GET") return json({ active: (await gym.get("active", { type: "json" })) || null })
    if (req.method === "POST") {
      let body: any
      try { body = await req.json() } catch { return json({ error: "bad json" }, 400) }
      const a = body?.active
      if (a == null) { await gym.delete("active"); return json({ ok: true }) }
      const s = JSON.stringify(a)
      if (s.length > 20000) return json({ error: "too big" }, 413)
      await gym.setJSON("active", { ...a, updatedAt: Date.now() })
      return json({ ok: true })
    }
    return json({ error: "not allowed" }, 405)
  }

  // My foods: Benchmark posts its saved and scanned foods so the glasses can find them.
  if (new URL(req.url).pathname.endsWith("/foods")) {
    const foodStore = getStore({ name: "meals", consistency: "strong" })
    if (req.method === "GET") return json({ foods: (await foodStore.get("userfoods", { type: "json" })) || [] })
    if (req.method === "POST") {
      let body: any
      try { body = await req.json() } catch { return json({ error: "bad json" }, 400) }
      const foods = (Array.isArray(body?.foods) ? body.foods : []).slice(0, 500).map(cleanFood).filter(Boolean)
      await foodStore.setJSON("userfoods", foods)
      return json({ saved: foods.length })
    }
    return json({ error: "not allowed" }, 405)
  }

  const store = getStore({ name: "meals", consistency: "strong" })
  const ack = new URL(req.url).pathname.endsWith("/ack")

  if (req.method === "GET") {
    const { blobs } = await store.list({ prefix: "m/" })
    const entries = (await Promise.all(blobs.slice(0, 500).map(b => store.get(b.key, { type: "json" })))).filter(Boolean)
    return json({ entries })
  }

  if (req.method === "POST" && !ack) {
    let body: any
    try { body = await req.json() } catch { return json({ error: "bad json" }, 400) }
    const list = (Array.isArray(body?.entries) ? body.entries : []).slice(0, 200).map(clean).filter(Boolean) as any[]
    await Promise.all(list.map(e => store.setJSON(`m/${e.id}`, e)))
    return json({ saved: list.map(e => e.id) })
  }

  if (req.method === "POST" && ack) {
    let body: any
    try { body = await req.json() } catch { return json({ error: "bad json" }, 400) }
    const ids = (Array.isArray(body?.ids) ? body.ids : []).filter((x: unknown) => typeof x === "string" && /^[\w-]{4,64}$/.test(x)).slice(0, 500)
    await Promise.all(ids.map((id: string) => store.delete(`m/${id}`)))
    return json({ removed: ids.length })
  }

  return json({ error: "not allowed" }, 405)
}

export const config: Config = { path: ["/api/meals", "/api/meals/ack", "/api/active", "/api/foods"] }
