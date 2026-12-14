// Instruments, session windows (New York time) and desk roster.

export const INSTRUMENTS = [
  { sym: 'NQ', name: 'Nasdaq-100', micro: 'MNQ', tick: 0.25, pv: 20, mpv: 2, dp: 2 },
  { sym: 'ES', name: 'S&P 500', micro: 'MES', tick: 0.25, pv: 50, mpv: 5, dp: 2 },
  { sym: 'YM', name: 'Dow', micro: 'MYM', tick: 1, pv: 5, mpv: 0.5, dp: 0 },
  { sym: 'RTY', name: 'Russell 2000', micro: 'M2K', tick: 0.1, pv: 50, mpv: 5, dp: 1 },
  { sym: 'GC', name: 'Gold', micro: 'MGC', tick: 0.1, pv: 100, mpv: 10, dp: 1 },
  { sym: 'SI', name: 'Silver', micro: 'SIL', tick: 0.005, pv: 5000, mpv: 1000, dp: 3 },
  { sym: 'CL', name: 'Crude oil', micro: 'MCL', tick: 0.01, pv: 1000, mpv: 100, dp: 2 },
  { sym: 'HG', name: 'Copper', micro: 'MHG', tick: 0.0005, pv: 25000, mpv: 2500, dp: 4 },
];
export const INSTR = Object.fromEntries(INSTRUMENTS.map(i => [i.sym, i]));

// Pairs used by the stat-arb desk and the SMT desk (A is traded, B is the reference).
export const PAIRS = [['NQ', 'ES'], ['ES', 'YM'], ['GC', 'SI'], ['RTY', 'ES']];

// Default session windows in New York time. Users can edit them in Settings.
export const DEFAULT_SESSIONS = [
  { id: 'asia', name: 'Asia open', start: '20:00', end: '23:00', open: '20:00' },
  { id: 'london', name: 'London open', start: '02:00', end: '05:00', open: '03:00' },
  { id: 'ny', name: 'New York open', start: '08:30', end: '11:00', open: '09:30' },
  // All-day scanning (callouts plan): late morning through the London close, and the NY afternoon.
  // `extra` windows have no opening-range trade and no session-open check message.
  { id: 'ldnclose', name: 'London close', start: '11:00', end: '12:00', open: '11:00', extra: true },
  { id: 'nypm', name: 'NY afternoon', start: '13:30', end: '15:30', open: '13:30', extra: true },
];

export const FLOORS = [
  { id: 'quant', name: 'Quant floor', short: 'Floor 1', blurb: 'Systematic desks, grouped into six rooms: trend and breakout, mean reversion, the session clock, calendar and events, cross-asset, and order flow.',
    wings: [
      { id: 'q-trend', name: 'Trend & breakout', blurb: 'Desks that join moves already under way: channel breakouts, squeezes and clean trend candles.' },
      { id: 'q-rev', name: 'Mean reversion', blurb: 'Desks that fade stretches back to a fair price: z-scores, VWAP, gaps, lunch chop and options pins.' },
      { id: 'q-clock', name: 'Session clock', blurb: 'Desks built around set times of the day: the opening range, initial balance, opening drive, London close, power hour and the close.' },
      { id: 'q-cal', name: 'Calendar & events', blurb: 'Desks keyed to the calendar: overnight drift, turn of month, seasonality, the crude report and CPI / FOMC.' },
      { id: 'q-cross', name: 'Cross-asset', blurb: 'Desks that read one market off another: pairs, gold/silver, NQ vs ES, the VIX curve and copper/gold.' },
      { id: 'q-flow', name: 'Order flow', blurb: 'Volume-based desks. Delta and absorption are estimated from bars until a real-time tick feed is connected, so they stay on paper until then.' },
    ] },
  { id: 'lab', name: 'Quant research lab', short: 'Floor 4', blurb: 'Math-model desks built from published research, plus adaptive models that change with the market.',
    wings: [
      { id: 'l-papers', name: 'Published papers', blurb: 'Oxford-Man trend signals, the Wharton variance-ratio test, intraday momentum (JFE), Princeton jump tests, NYU Ornstein-Uhlenbeck stat-arb, and Hong–Stein under/overreaction.' },
      { id: 'l-adapt', name: 'Adaptive models', blurb: 'A Kalman filter for trend with less lag, and a Hurst exponent that switches between trend and mean-reversion playbooks.' },
    ] },
  { id: 'ict', name: 'ICT / SMC floor', short: 'Floor 2', blurb: 'Smart-money desks from the ICT & SMC playbook, grouped into three rooms: liquidity, structure and blocks, time and bias.',
    wings: [
      { id: 'i-liq', name: 'Liquidity', blurb: 'Where stops sit and where price is drawn: sweeps, the Judas swing, opening gaps, liquidity voids and CBDR projections.' },
      { id: 'i-struct', name: 'Structure & blocks', blurb: 'Shifts in structure and the zones they leave: MSS, fair value gaps, breaker and mitigation blocks, SMT and the A+ model.' },
      { id: 'i-time', name: 'Time & bias', blurb: 'When and which way: the Silver Bullet, ICT macros, Power of 3, quarterly theory and the daily bias.' },
    ] },
];
export const WINGS = Object.fromEntries(FLOORS.flatMap(f => f.wings.map(w => [w.id, { ...w, floor: f.id }])));

export const DESKS = [
  // ---------- Floor 1: quant ----------
  { id: 'turtle', wing: 'q-trend', floor: 'quant', name: 'Turtle breakout', analyst: 'Rhea', hue: 32,
    rule: '15-min Donchian breakout: close beyond the prior 20-bar high or low with ADX(14) above 20. Stop 2 × ATR(20), trail on the 10-bar opposite channel.',
    source: 'Guide §1b, Donchian channel and the Turtle system' },
  { id: 'trend', wing: 'q-trend', floor: 'quant', name: 'Trend momentum', analyst: 'Marco', hue: 200,
    rule: 'EMA(9) crosses EMA(21) on 5-min in the direction of the daily time-series momentum (60-day return) and the 200-EMA. Stop 1.5 × ATR(14).',
    source: 'Guide §1a and §1c, MA crossover and TSMOM' },
  { id: 'meanrev', wing: 'q-rev', floor: 'quant', name: 'Mean reversion', analyst: 'Ines', hue: 280,
    rule: 'RSI(2) below 10 and a close outside the 20-bar 2σ Bollinger band, only with the 200-EMA trend (buy dips in uptrends). Target the mean; stop at z = 3.5.',
    source: 'Guide §3b, Bollinger, RSI(2) and z-score' },
  { id: 'vwap', wing: 'q-rev', floor: 'quant', name: 'VWAP bands', analyst: 'Tomas', hue: 160,
    rule: 'A bar closes beyond the 2σ session-VWAP band, then the next bar closes back inside. Fade toward VWAP; stop beyond the stretch extreme.',
    source: 'Guide §11b, VWAP reversion' },
  { id: 'orb', wing: 'q-clock', floor: 'quant', name: 'Opening range', analyst: 'Priya', hue: 10,
    rule: 'Range of the first 15 minutes after each session open. First 5-min close outside it triggers; stop at the range midpoint, targets 1R and 2R.',
    source: 'Guide §11a, opening range breakout' },
  { id: 'pairs', wing: 'q-cross', floor: 'quant', name: 'Stat-arb pairs', analyst: 'Kenji', hue: 230,
    rule: 'Rolling 120-bar hedge ratio on log prices (NQ/ES, ES/YM, GC/SI, RTY/ES). Enter when the spread z-score crosses ±2, exit at 0, stop at ±3.5.',
    source: 'Guide §4b, cointegration pairs trading' },
  // ---------- Floor 4: quant research lab (math models from published research) ----------
  { id: 'oxford', wing: 'l-papers', floor: 'lab', name: 'Oxford-Man trend', analyst: 'Theo', hue: 210,
    rule: 'Blend of three volatility-normalised MACD signals (8/24, 16/48, 32/96 bars) as in the Oxford-Man deep-momentum papers. Enter when the blend crosses ±0.5; skip if a CUSUM changepoint fired in the last 6 bars (slow momentum, fast reversion). Stop 1.5 × ATR.',
    source: 'Lim, Zohren & Roberts (2019), Oxford-Man Institute; Wood, Roberts & Zohren (2021), "Slow Momentum with Fast Reversion"', url: 'https://arxiv.org/abs/1904.04912' },
  { id: 'vratio', wing: 'l-papers', floor: 'lab', name: 'Variance-ratio regime', analyst: 'Grace', hue: 120,
    rule: 'Lo–MacKinlay variance ratio VR(4) on the last 120 five-minute returns. VR significantly below 1 (z < −2): fade 2σ stretches from the 20-bar mean. Significantly above 1 (z > 2): follow 20-bar breakouts.',
    source: 'Lo & MacKinlay (1988), Review of Financial Studies; Wharton (UPenn) Rodney L. White Center working paper', url: 'https://ideas.repec.org/a/oup/rfinst/v1y1988i1p41-66.html' },
  { id: 'intramom', wing: 'l-papers', floor: 'lab', name: 'Intraday momentum', analyst: 'Sam', hue: 20,
    rule: 'The return from the prior 16:00 settle to 10:00 New York predicts the 15:30–16:00 return. At 15:30, trade in the direction of the morning move when it is larger than 0.3 × the daily ATR. Exit by 16:00.',
    source: 'Gao, Han, Li & Zhou (2018), "Market Intraday Momentum", Journal of Financial Economics; covered by the Alpha Architect newsletter', url: 'https://econpapers.repec.org/RePEc:eee:jfinec:v:129:y:2018:i:2:p:394-414', windows: [['15:30', '16:00']] },
  { id: 'jumps', wing: 'l-papers', floor: 'lab', name: 'Jump detector', analyst: 'Nadia', hue: 330,
    rule: 'Lee–Mykland statistic: each 5-min return divided by bipower-variation volatility over the last 78 bars. A |L| above 4.6 is a jump. Because jumps cluster, trade continuation only if the next bar closes beyond the jump bar.',
    source: 'Aït-Sahalia & Jacod (2009), "Testing for Jumps in a Discretely Observed Process", Annals of Statistics (Princeton); Lee & Mykland (2008), Review of Financial Studies', url: 'https://arxiv.org/abs/0903.0226' },
  { id: 'ou', wing: 'l-papers', floor: 'lab', name: 'OU s-score stat-arb', analyst: 'Leo', hue: 260,
    rule: 'Fit an Ornstein–Uhlenbeck process to the 60-bar spread residual of each pair (NQ/ES, ES/YM, GC/SI, RTY/ES). Trade only when the half-life is under 30 bars. Enter at s-score ±1.25, exit at ±0.5, stop at ±2.5.',
    source: 'Avellaneda & Lee (2010), "Statistical Arbitrage in the US Equities Market", Quantitative Finance (NYU Courant)', url: 'https://math.nyu.edu/~avellane/AvellanedaLeeStatArb071008.pdf' },
  { id: 'react', wing: 'l-papers', floor: 'lab', name: 'Under/overreaction', analyst: 'Iris', hue: 170,
    rule: 'A 1-hour move larger than 2σ of hourly returns is news being absorbed slowly: buy the first pullback to its 38.2% retracement within two hours (underreaction). Size is scaled by target ÷ realised volatility.',
    source: 'Hong & Stein (1999), "A Unified Theory of Underreaction, Momentum Trading and Overreaction", Journal of Finance (Harvard / Princeton authors); sizing from Moreira & Muir (2017), "Volatility-Managed Portfolios"', url: 'https://www.nber.org/papers/w6324' },
  // ---------- Floor 2: ICT / SMC ----------
  { id: 'sweep', wing: 'i-liq', floor: 'ict', name: 'Liquidity sweeps', analyst: 'Dana', hue: 45,
    rule: 'Price trades through a marked pool (PDH/PDL, Asia and London highs and lows) and a body closes back inside within three candles: turtle soup.',
    source: 'Playbook Part 3, liquidity pools' },
  { id: 'mss', wing: 'i-struct', floor: 'ict', name: 'Market structure', analyst: 'Omar', hue: 340,
    rule: 'A sweep of a recent swing, then within 30 minutes a displacement body (≥ 1 × ATR14) closes through the opposite swing and leaves an FVG. Entry at the gap CE.',
    source: 'Playbook Part 4, MSS with displacement' },
  { id: 'fvg', wing: 'i-struct', floor: 'ict', name: 'Fair value gaps', analyst: 'Lena', hue: 190,
    rule: 'Displacement FVG in the direction of the daily draw. Alert on the first return into the gap; entry at the consequent encroachment (50%).',
    source: 'Playbook Part 5, fair value gaps' },
  { id: 'silver', wing: 'i-time', floor: 'ict', name: 'Silver Bullet', analyst: 'Felix', hue: 55,
    rule: 'Inside 3–4, 10–11 and 14–15 NY: price takes the prior 30-minute high or low, then leaves an FVG toward the draw. Only if the next pool is at least 2R away.',
    source: 'Playbook Part 11, Silver Bullet', windows: [['03:00', '04:00'], ['10:00', '11:00'], ['14:00', '15:00']] },
  { id: 'smt', wing: 'i-struct', floor: 'ict', name: 'SMT divergence', analyst: 'Aisha', hue: 300,
    rule: 'Correlated pairs disagree at a swing: one sweeps its low (or high) and the other fails to confirm. Context alert for a reversal.',
    source: 'Playbook Part 9, SMT divergence' },
  { id: 'aplus', wing: 'i-struct', floor: 'ict', name: 'A+ model', analyst: 'Victor', hue: 140,
    rule: 'Daily draw, sweep on the right side of the midnight open, displacement MSS with FVG, OTE limit at 0.705, stop 4 ticks past the sweep, TP1 ≥ 2R. SMT decides A+ vs A.',
    source: 'Playbook Part 12, the 13 rules' },
  // ---------- Added Dec 14 (ideas 19-64). New desks start on paper for two weeks. ----------
  // Quant floor · Trend & breakout
  { id: 'donchian', wing: 'q-trend', floor: 'quant', name: 'Donchian 20/55', analyst: 'Bruno', hue: 25, paper: true,
    rule: '5-min close beyond the prior 55-bar high or low. Stop 2 × ATR(20); trail on the 20-bar opposite channel or 3 ATR.', source: 'Turtle System 2 (Faith, "Way of the Turtle"), tuned for intraday futures' },
  { id: 'keltner', wing: 'q-trend', floor: 'quant', name: 'Keltner squeeze', analyst: 'Celine', hue: 300, paper: true,
    rule: 'Bollinger bands (20, 2σ) sit inside the Keltner channel (20, 1.5 ATR) for at least 6 bars, then release. Trade the side of the 20-bar mean; stop just past the Keltner midline.', source: 'John Carter, "Mastering the Trade" (TTM squeeze)' },
  { id: 'nr7', wing: 'q-trend', floor: 'quant', name: 'NR7 contraction', analyst: 'Hugo', hue: 60, paper: true,
    rule: 'Yesterday was the narrowest range of 7 sessions (NR7) or an inside day. Trade the first close beyond its high or low; stop at its midpoint; target 1× and 1.8× its range.', source: 'Toby Crabel, "Day Trading with Short Term Price Patterns and Opening Range Breakout"' },
  { id: 'heikin', wing: 'q-trend', floor: 'quant', name: 'Heikin-Ashi trend', analyst: 'Mei', hue: 350, paper: true,
    rule: 'With price on the right side of a sloping 50-EMA, two or more Heikin-Ashi candles against the trend, then a clean trend candle with no opposite wick. Stop past the pullback.', source: 'Heikin-Ashi technique (Valcu, "Using the Heikin-Ashi Technique")' },
  // Quant floor · Mean reversion
  { id: 'gapfill', wing: 'q-rev', floor: 'quant', name: 'Gap fill', analyst: 'Rosa', hue: 15, paper: true,
    rule: 'At 9:35 NY, the open is under 0.5% away from yesterday\'s 16:00 close and not yet filled. Fade toward the close; out by 10:30.', source: 'Opening gap studies; widely documented gap-fill tendency of index futures' },
  { id: 'lunch', wing: 'q-rev', floor: 'quant', name: 'Lunch fade', analyst: 'Arjun', hue: 95, paper: true,
    rule: '12:00–13:30 NY: price pokes past the last hour\'s high or low and closes back inside. Fade to the middle; out by 13:45.', source: 'Intraday volume and volatility seasonality (the U-shaped day)', windows: [['12:00', '13:30']] },
  { id: 'avwap', wing: 'q-rev', floor: 'quant', name: 'Anchored VWAP', analyst: 'Elena', hue: 175, paper: true,
    rule: 'VWAP anchored at the last major swing low (support) and swing high (resistance). Buy a pullback that holds the swing-low VWAP; sell a rally that fails at the swing-high VWAP.', source: 'Brian Shannon, "Maximum Trading Gains with Anchored VWAP"' },
  { id: 'opex', wing: 'q-rev', floor: 'quant', name: 'Opex pin', analyst: 'Pablo', hue: 40, paper: true,
    rule: 'Thursday and Friday of monthly options expiration, 10:00–15:30: fade 1.5σ VWAP stretches back toward the nearest big strike (ES 50, NQ 250).', source: 'Ni, Pearson & Poteshman (2005), "Stock price clustering on option expiration dates", JFE' },
  // Quant floor · Session clock
  { id: 'ib', wing: 'q-clock', floor: 'quant', name: 'Initial balance', analyst: 'Wes', hue: 200, paper: true,
    rule: 'First hour (9:30–10:30) range. If it is narrow (under 35% of the daily ATR), trade the first close outside it; stop at its midpoint; targets 1× and 1.5× the IB. Wide IBs are skipped (range days).', source: 'Dalton, "Mind Over Markets" (Market Profile initial balance)' },
  { id: 'drive', wing: 'q-clock', floor: 'quant', name: 'Opening drive', analyst: 'Kat', hue: 330, paper: true,
    rule: 'At 9:45 the first 15 minutes are classed as a drive, a test of yesterday\'s high or low, a rejection, or an auction. Drives are followed, tests and rejections reversed, auctions skipped.', source: 'Dalton, "Mind Over Markets" (open types)' },
  { id: 'ldnclose', wing: 'q-clock', floor: 'quant', name: 'London close reversal', analyst: 'Oliver', hue: 220, paper: true,
    rule: 'If London moved more than 40% of a daily ATR since 3:00, fade it between 11:00 and 11:45 NY on the first bar that breaks the prior bar the other way. Targets 38% and 50% of the move.', source: 'London fix and European close flows (11:00–11:30 NY)', windows: [['11:00', '11:45']] },
  { id: 'power', wing: 'q-clock', floor: 'quant', name: 'Power hour', analyst: 'Jade', hue: 150, paper: true,
    rule: 'At 15:00, a trend day (half a daily ATR from the open, on the right side of VWAP, near the extreme) is joined into the close. Out at 16:00.', source: 'Gao, Han, Li & Zhou (2018) intraday momentum; end-of-day trend persistence', windows: [['15:00', '16:00']] },
  { id: 'moc', wing: 'q-clock', floor: 'quant', name: 'MOC imbalance', analyst: 'Reggie', hue: 270, paper: true,
    rule: 'At 15:50, a firm 15:30–15:50 push in the day\'s direction is read as the side of the closing imbalance and followed to 16:00. The real NYSE imbalance feed is paid, so this is a stand-in.', source: 'NYSE closing auction imbalance publications (15:50)', windows: [['15:30', '16:00']] },
  // Quant floor · Calendar & events
  { id: 'overnight', wing: 'q-cal', floor: 'quant', name: 'Overnight drift', analyst: 'Nora', hue: 240, paper: true,
    rule: 'Equity index futures only. Long at the 16:00 close when price is above its 20-day average; flat at the 9:30 open. Wide stop (0.6 daily ATR).', source: 'Lou, Polk & Skouras (2019), "A Tug of War: Overnight Versus Intraday Expected Returns", JFE', windows: [['15:55', '16:00']] },
  { id: 'tom', wing: 'q-cal', floor: 'quant', name: 'Turn of month', analyst: 'Abe', hue: 110, paper: true,
    rule: 'ES and NQ: long from the open of the second-to-last trading day of the month to the close of the third trading day of the next.', source: 'Lakonishok & Smidt (1988); McConnell & Xu (2008), "Equity Returns at the Turn of the Month", FAJ' },
  { id: 'season', wing: 'q-cal', floor: 'quant', name: 'Seasonality', analyst: 'Clara', hue: 80, paper: true,
    rule: 'Day-of-week tendencies from six months of daily bars. Trades a Tuesday reversal of a big Monday (over half a daily ATR) and the long bias of pre-holiday sessions.', source: 'Ariel (1990), "High Stock Returns before Holidays", JF; day-of-week effect literature' },
  { id: 'eia', wing: 'q-cal', floor: 'quant', name: 'Crude inventory day', analyst: 'Diego', hue: 20, paper: true,
    rule: 'CL only, Wednesdays 10:30 NY (the EIA report). If the first spike runs 1.2 ATR and then closes back through the pre-release price, fade it. Out by noon.', source: 'EIA Weekly Petroleum Status Report event studies', windows: [['10:30', '11:15']] },
  { id: 'news', wing: 'q-cal', floor: 'quant', name: 'CPI / FOMC playbook', analyst: 'Ruth', hue: 0, paper: true,
    rule: 'On red-folder US news: wait out the first 5-minute bar, mark its range, and when price closes beyond it, place a limit on the retest of the broken edge. Stop past the other side.', source: 'Event-driven futures playbooks; calendar from the Forex Factory feed' },
  // Quant floor · Cross-asset
  { id: 'gsr', wing: 'q-cross', floor: 'quant', name: 'Gold/silver ratio', analyst: 'Silas', hue: 50, paper: true,
    rule: 'Gold ÷ silver price ratio, z-score over 240 five-minute bars. Enter at ±2σ with dollar-neutral legs, exit at the mean, stop at 3.5σ.', source: 'Ratio mean reversion between precious metals (Guide §4, pairs)' },
  { id: 'nqes', wing: 'q-cross', floor: 'quant', name: 'NQ/ES relative strength', analyst: 'Tara', hue: 190, paper: true,
    rule: 'When NQ outperforms ES by 1.5σ over an hour and sits on the same side of VWAP, trade NQ in the lead direction. If ES fails to confirm NQ\'s new high or low, it is flagged as SMT.', source: 'Relative-strength rotation between Nasdaq and S&P futures' },
  { id: 'vixts', wing: 'q-cross', floor: 'quant', name: 'VIX term structure', analyst: 'Max', hue: 0, paper: true,
    rule: 'VIX ÷ VIX3M above 1 means backwardation (stress). On the flip, short ES or NQ on a break of the 30-minute low; when it flips back, look for longs. Also tilts equity confidence while inverted.', source: 'Simon & Campasano (2014), "The VIX Futures Basis", Journal of Derivatives' },
  { id: 'cugold', wing: 'q-cross', floor: 'quant', name: 'Copper/gold ratio', analyst: 'Ingrid', hue: 30, paper: true,
    rule: 'Copper ÷ gold 20-day change above +2% is a growth signal (long-only NQ/ES), below −2% a slowdown signal (short-only). Enter on a VWAP test that holds.', source: 'Copper/gold ratio as a growth and yields lead (Gundlach; Erb & Harvey on commodity signals)' },
  // Quant floor · Order flow
  { id: 'delta', wing: 'q-flow', floor: 'quant', name: 'Delta divergence', analyst: 'Yusuf', hue: 130, paper: true, needsFlow: true,
    rule: 'Price makes a new 20-bar high (low) while cumulative session delta is lower (higher) than at the last one. Early reversal flag. Delta is estimated from bars until a tick feed is connected.', source: 'Order flow analysis (cumulative volume delta)' },
  { id: 'absorb', wing: 'q-flow', floor: 'quant', name: 'Absorption', analyst: 'Bea', hue: 340, paper: true, needsFlow: true,
    rule: 'Volume 2.5× its 20-bar average at a 20-bar extreme with a small range: someone large is absorbing the flow. Trade with the absorber; stop past the bar.', source: 'Order flow analysis (absorption at the extremes)' },
  { id: 'vprofile', wing: 'q-flow', floor: 'quant', name: 'Volume profile', analyst: 'Ravi', hue: 260, paper: true,
    rule: 'Yesterday\'s value area (70% of volume) and POC. If today opens outside value and closes back inside for two bars, target the far edge (the 80% rule), then the nearest naked POC.', source: 'Dalton, "Mind Over Markets" (Market Profile, the 80% rule)' },
  // Research lab · Adaptive models
  { id: 'kalman', wing: 'l-adapt', floor: 'lab', name: 'Kalman trend', analyst: 'Ada', hue: 280, paper: true,
    rule: 'A two-state Kalman filter (level and slope) on 5-min closes, with noise scaled to recent volatility. Enter when the slope t-statistic crosses ±1.5 with price on the same side of the filtered level.', source: 'Kalman (1960); Harvey, "Forecasting, Structural Time Series Models and the Kalman Filter"' },
  { id: 'hurst', wing: 'l-adapt', floor: 'lab', name: 'Hurst regime', analyst: 'Boris', hue: 100, paper: true,
    rule: 'Hurst exponent from the variance of aggregated returns (lags 1–16 over 128 bars). H above 0.55: follow 20-bar breakouts. H below 0.45: fade 2σ stretches. In between: stand aside.', source: 'Hurst (1951); Mandelbrot & Wallis (1969); Peters, "Fractal Market Analysis"' },
  // ICT floor · Liquidity
  { id: 'judas', wing: 'i-liq', floor: 'ict', name: 'Judas swing', analyst: 'Cole', hue: 10, paper: true,
    rule: 'London (02:00–04:00) or NY (09:30–10:30): price runs through a liquidity pool on one side of the open, then closes back across the open. Trade the true direction; stop past the sweep.', source: 'ICT, the Judas swing', windows: [['02:00', '04:00'], ['09:30', '10:30']] },
  { id: 'gaps', wing: 'i-liq', floor: 'ict', name: 'NWOG / NDOG', analyst: 'Zara', hue: 320, paper: true,
    rule: 'New week (Friday close to Sunday open) and new day (17:00 close to 18:00 open) gaps. When price returns to a gap\'s middle and rejects it, trade off the gap; it acts as support or resistance and as a magnet.', source: 'ICT, opening gaps (NWOG / NDOG)' },
  { id: 'void', wing: 'i-liq', floor: 'ict', name: 'Liquidity void', analyst: 'Pierre', hue: 210, paper: true,
    rule: 'A displacement candle (range 2.2 ATR, body 70%) leaves a void. When price closes back into it within four hours, trade the fill to its middle and its start.', source: 'ICT, liquidity voids' },
  { id: 'cbdr', wing: 'i-liq', floor: 'ict', name: 'CBDR projection', analyst: 'Lucia', hue: 160, paper: true,
    rule: 'Central Bank Dealers Range (14:00–20:00 NY), or the Asia range if CBDR is too wide. Project its width in standard deviations; fade a tag of 2–2.5 SD in London or NY.', source: 'ICT, CBDR and Asian range standard deviations' },
  // ICT floor · Structure & blocks
  { id: 'breaker', wing: 'i-struct', floor: 'ict', name: 'Breaker & mitigation', analyst: 'Hana', hue: 0, paper: true,
    rule: 'After a sweep and a break of structure, the failed order block flips: a breaker (with a sweep, A) or a mitigation block (without, B). Limit on the retest; stop past the block.', source: 'ICT, breaker and mitigation blocks' },
  // ICT floor · Time & bias
  { id: 'macro', wing: 'i-time', floor: 'ict', name: 'ICT macro times', analyst: 'Kofi', hue: 45, paper: true,
    rule: '9:50–10:10 and 10:50–11:10 NY: price takes the prior 20-minute high or low, then displaces the other way with an FVG. Limit at the FVG middle.', source: 'ICT, algorithmic macro times', windows: [['09:50', '10:10'], ['10:50', '11:10']] },
  { id: 'po3', wing: 'i-time', floor: 'ict', name: 'Power of 3', analyst: 'Esme', hue: 290, paper: true,
    rule: 'Accumulation in Asia, manipulation in London (takes one side of Asia only), distribution in New York the other way. Enter on the first NY FVG with the bias, on the right side of the midnight open.', source: 'ICT, Power of Three (AMD)', windows: [['08:30', '11:00']] },
  { id: 'quarter', wing: 'i-time', floor: 'ict', name: 'Quarterly theory', analyst: 'Ivan', hue: 120, paper: true,
    rule: 'Each 6-hour session splits into four 90-minute quarters. If Q2 takes only one side of Q1 and closes back inside, enter at the start of Q3 toward the other side.', source: 'Quarterly theory (Daye), built on ICT time cycles' },
  { id: 'bias', wing: 'i-time', floor: 'ict', name: 'Daily bias', analyst: 'June', hue: 60, paper: true,
    rule: 'Yesterday\'s close in its upper half means a long-only day toward PDH (lower half: short-only toward PDL). Enter when NY dips under the midnight open and closes back over it. Also nudges other ICT desks\' confidence.', source: 'Playbook Part 2, daily bias and draw on liquidity', windows: [['09:30', '11:00']] },
];

export const NEW_DESK_DATE = '2026-12-14';
