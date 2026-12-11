# Quant Office

A living trading tower for futures traders. Walk in from the street, take the elevator, and watch twelve analysts work: their screens sweep live charts, their speech bubbles report what they are measuring on each market, and they jump up when a setup fires. The trade board on floor 3 posts every setup. The VP in the penthouse calls only setups whose estimated chance of reaching TP1 before the stop is **60% or more** with positive expected value, and those are the ones that notify you by default.

Confidence is estimated from how that desk's earlier setups (on that market and overall) actually played out before the new one fired, shrunk toward a 40% prior, then adjusted for agreement between desks and the A+/A/B grade. It is an estimate, not a guarantee.

The office layout: Two floors of desks, each running one strategy, scan **NQ, ES, YM, RTY, GC, SI, CL and HG** during the **Asia, London and New York opens** (New York time) and alert you with entry, stop and targets when a setup fires.

- **Floor 1, Quant:** Turtle breakout, trend momentum (EMA cross + time-series momentum), RSI(2)/Bollinger mean reversion, VWAP σ-band reversion, opening range breakout, stat-arb pairs (NQ/ES, ES/YM, GC/SI, RTY/ES).
- **Floor 2, ICT / SMC:** liquidity sweeps, market structure shift, fair value gap returns, Silver Bullet, SMT divergence, and the full A+ (2022) model graded A+ / A / B.

Every desk also replays its own rules over the last five days of 5-minute bars, so you can see how often it fires and how those setups played out (win rate and average R, before costs).

Alerts: in-page feed, sound, desktop notifications, and optional phone push through the free [ntfy](https://ntfy.sh) app (set a topic in Settings).

> Education and research only, not financial advice. Free Yahoo futures data is delayed about 10 minutes for CME markets.

## Run it

Needs Node 18 or newer, no dependencies.

```bash
npm start          # http://localhost:3000
npm test           # runs every desk on the simulated feed
```

## Put it online (free)

**Vercel:** import this repository at vercel.com/new. No settings needed: `vercel.json` serves `public/` and the `api/bars` function proxies market data.

Any Node host (Render, Railway, Fly) also works with `npm start`.

## How it's built

| Path | What it does |
| --- | --- |
| `lib/yahoo.js`, `api/bars.js`, `server.js` | Data proxy for 5-minute and daily bars, whitelisted to the 8 futures |
| `public/js/config.js` | Markets, session windows, desk roster and rules |
| `public/js/indicators.js` | EMA, ATR, RSI, ADX, VWAP bands, swings, FVGs, ICT day levels |
| `public/js/quant.js` | Floor 1 desks |
| `public/js/ict.js` | Floor 2 desks |
| `public/js/engine.js` | Runs desks, replays outcomes, desk stats |
| `public/js/app.js` | Office UI, alert feed, notifications, settings |

To use a real-time feed, replace `lib/yahoo.js` with your broker's API and keep the same `{bars:[[t,o,h,l,c,v]]}` response shape.
