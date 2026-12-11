# Benchmark Glasses

A voice food logger for the Even Realities G2. Tap the temple or the R1 ring, say what you ate, check it on the display, and it goes into Benchmark.

Live app: https://rebuiltbuck.github.io/benchmark/glasses/

## How it works

1. **Tap** on the glasses (temple or ring). The glasses mic listens and the words show up on the display.
2. **Pause** for a second, or tap again, and it looks up each food in Benchmark's own food list (`../foods-usda.txt`), using the same search Benchmark uses.
3. **Review** on the display: the top line is *Log it*. Scroll down to an item and tap it to change the amount, swap the food or remove it. Double-tap goes back.
4. Logged meals wait on the phone. In the Even app, open the app and tap **Copy for Benchmark**, then in Benchmark go to **Food** and tap **From glasses**. Benchmark skips anything it already has.

Speech to text uses Deepgram (streaming, `nova-3`). The key is pasted once on the phone and kept in the Even app's storage.

## Controls on the glasses

| Screen | Tap | Double-tap |
|---|---|---|
| Home | Start listening | Close the app |
| Listening | Done talking | Cancel |
| Review | Pick the highlighted line | Back to home |
| Item | Pick the highlighted line | Back to the review |

## Automatic updates to Even Hub

`.github/workflows/even-hub.yml` (at the repo root) runs on every push that touches `glasses-src/`. It builds the app, packs it with its own copy of the food list, uploads it to Even Hub, puts it on the Beta channel and makes sure your account is a beta tester. The version is `0.1.<run number>`, so it always goes up.

One-time login (needs a terminal with Node 20.17+, for example a GitHub Codespace on this repo):

```bash
npx -y @evenrealities/evenhub-cli login
cat ~/.config/evenhub/credentials.yaml
```

Copy everything it prints into a repo secret named `EVENHUB_CREDENTIALS` (Settings → Secrets and variables → Actions). Don't run `evenhub logout` afterwards: that cancels the saved login. If uploads later fail with "login has expired", log in again and replace the secret.

## Develop

```bash
npm install
npm run dev            # http://localhost:5173
npm run simulate       # Even's G2 simulator
npm test               # parser + food matching checks (needs ../foods-usda.txt copied to test-foods.txt)
npm run build          # -> dist/, copied to ../glasses/ for GitHub Pages
npx evenhub qr --url http://<your-ip>:5173   # load the dev server on real glasses
```

Testing hooks (only work against this computer): `?say=two eggs and toast` runs a phrase as if spoken; `?stt=ws://127.0.0.1:9999` points speech at a local stand-in server.

## Files

- `src/parse.ts` turns speech into pieces with an amount and unit.
- `src/foods.ts` is Benchmark's USDA search, plus a best-single-pick layer for the glasses.
- `src/entries.ts` picks portions and builds Benchmark food entries.
- `src/stt.ts` is the Deepgram streaming client.
- `src/app.ts` is the state machine shared by the glasses and the phone screen.
- `src/glasses.ts` draws the G2 display. `src/ui.ts` is the phone screen.
