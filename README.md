# Quant Office

A living trading tower for futures traders. Walk in from the street, take the elevator, and watch eighteen analysts work: their screens sweep live charts, their speech bubbles report what they are measuring on each market, and they jump up when a setup fires. The trade board on floor 3 posts every setup. The VP in the penthouse calls only setups whose estimated chance of reaching TP1 before the stop is **60% or more** with positive expected value, and those are the ones that notify you by default.

Confidence is estimated from how that desk's earlier setups (on that market and overall) actually played out before the new one fired, shrunk toward a 40% prior, then adjusted for agreement between desks and the A+/A/B grade. It is an estimate, not a guarantee.

The office layout: Two floors of desks, each running one strategy, scan **NQ, ES, YM, RTY, GC, SI, CL and HG** during the **Asia, London and New York opens** (New York time) and alert you with entry, stop and targets when a setup fires.

- **Floor 1, Quant:** Turtle breakout, trend momentum (EMA cross + time-series momentum), RSI(2)/Bollinger mean reversion, VWAP σ-band reversion, opening range breakout, stat-arb pairs (NQ/ES, ES/YM, GC/SI, RTY/ES).
- **Floor 2, ICT / SMC:** liquidity sweeps, market structure shift, fair value gap returns, Silver Bullet, SMT divergence, and the full A+ (2022) model graded A+ / A / B.
- **Floor 3, Trade board:** every setup from every desk, with filters and a live heat map.
- **Floor 4, Research lab:** math-model desks from published research: Oxford-Man vol-scaled trend blend with a CUSUM changepoint filter (Lim, Zohren & Roberts 2019; Wood, Roberts & Zohren 2021), Lo–MacKinlay variance-ratio regime (1988), market intraday momentum (Gao, Han, Li & Zhou 2018, JFE), Lee–Mykland / Aït-Sahalia–Jacod jump tests, Avellaneda–Lee OU s-score stat-arb (2010), and Hong–Stein underreaction with Moreira–Muir vol-managed sizing.
- **Floor 5, Trade log:** log trades in plain words or a full form; P&L, R, MAE/MFE, matching to desk setups, and a step-by-step rights-and-wrongs review with grades, recurring mistakes, lessons and an equity curve. Export/import as JSON.
- **Floor 6, CEO:** a chat that plans each session (markets, bias, playbook, limits) and debriefs it afterwards; the focus it sets drives desk cycling, VP/Shot Caller badges and alerts.
- **Floor 7, Shot Caller:** NQ and ES only, quant and lab desks only, with live stance gauges.
- **Floor 8, Risk office:** your Lucid eval rules on screen (daily loss limit, end-of-day trailing drawdown, profit target, consistency), a desk lock when a limit is hit, a tilt detector with cooldowns, a Monte Carlo of your odds of passing with the best size, and the payout road to the garage milestones.
- **Floor 9, Market room:** red-folder news with an alert pause, day type (trend / range / chop, which the VP uses to weigh desks), expected range from VIX/VXN and ATR, overnight inventory against yesterday's value area, a key-level heat map, and the dollar / 10Y / VIX / VXN tape.
- **Live-trading helpers everywhere:** a data-as-of strip with stale-data warnings, contracts sized to your risk on every call, "missed it, don't chase" once price ran 1R, one-tap trade logging with a one-line why, setup replay, a pre-market checklist with a mood and sleep check-in, a weekly board meeting, a desk scorecard, your personal edge map, and "Ask Vivian" for why a setup was called or passed.
- **B1, Directory:** search and filter everything. **P, Garage:** milestone journal (TLX → Mustang at eval pass → M2 Competition at $5,000 payouts).

Journal data lives in the browser's localStorage; nothing is sent to a server.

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

### Optional server settings (Vercel → Project → Settings → Environment Variables)

| Variable | What it turns on |
| --- | --- |
| `DATA_PROVIDER=databento` + `DATABENTO_API_KEY` | Real-time CME bars from Databento instead of delayed Yahoo (falls back to Yahoo on error). |
| `ANTHROPIC_API_KEY` | Claude writes the "Ask Vivian" answers from the desks' numbers (model `claude-opus-5-5`, override with `ANALYST_MODEL`). Without it, answers come from the built-in explainer. |

### Background phone alerts

`.github/workflows/scan.yml` runs `scripts/scan.js` every 5 minutes during the session windows and pushes VP / Shot Caller calls to ntfy, so alerts arrive with the app closed. Add the repository secret `NTFY_TOPIC` (same topic as in the app's Settings) to turn it on. Optional repository variables: `ALERT_SYMS`, `NOTIFY_LEVEL`, `RISK_USD`. The page and the scanner share a reference line so the same call is never pushed twice.
