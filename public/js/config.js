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
];

export const FLOORS = [
  { id: 'quant', name: 'Quant floor', short: 'Floor 1', blurb: 'Systematic desks from the quant strategy guide: trend, momentum, mean reversion, VWAP, opening range and stat-arb.' },
  { id: 'ict', name: 'ICT / SMC floor', short: 'Floor 2', blurb: 'Smart-money desks from the ICT & SMC playbook: liquidity, structure, fair value gaps, Silver Bullet, SMT and the A+ model.' },
];

export const DESKS = [
  // ---------- Floor 1: quant ----------
  { id: 'turtle', floor: 'quant', name: 'Turtle breakout', analyst: 'Rhea', hue: 32,
    rule: '15-min Donchian breakout: close beyond the prior 20-bar high or low with ADX(14) above 20. Stop 2 × ATR(20), trail on the 10-bar opposite channel.',
    source: 'Guide §1b, Donchian channel and the Turtle system' },
  { id: 'trend', floor: 'quant', name: 'Trend momentum', analyst: 'Marco', hue: 200,
    rule: 'EMA(9) crosses EMA(21) on 5-min in the direction of the daily time-series momentum (60-day return) and the 200-EMA. Stop 1.5 × ATR(14).',
    source: 'Guide §1a and §1c, MA crossover and TSMOM' },
  { id: 'meanrev', floor: 'quant', name: 'Mean reversion', analyst: 'Ines', hue: 280,
    rule: 'RSI(2) below 10 and a close outside the 20-bar 2σ Bollinger band, only with the 200-EMA trend (buy dips in uptrends). Target the mean; stop at z = 3.5.',
    source: 'Guide §3b, Bollinger, RSI(2) and z-score' },
  { id: 'vwap', floor: 'quant', name: 'VWAP bands', analyst: 'Tomas', hue: 160,
    rule: 'A bar closes beyond the 2σ session-VWAP band, then the next bar closes back inside. Fade toward VWAP; stop beyond the stretch extreme.',
    source: 'Guide §11b, VWAP reversion' },
  { id: 'orb', floor: 'quant', name: 'Opening range', analyst: 'Priya', hue: 10,
    rule: 'Range of the first 15 minutes after each session open. First 5-min close outside it triggers; stop at the range midpoint, targets 1R and 2R.',
    source: 'Guide §11a, opening range breakout' },
  { id: 'pairs', floor: 'quant', name: 'Stat-arb pairs', analyst: 'Kenji', hue: 230,
    rule: 'Rolling 120-bar hedge ratio on log prices (NQ/ES, ES/YM, GC/SI, RTY/ES). Enter when the spread z-score crosses ±2, exit at 0, stop at ±3.5.',
    source: 'Guide §4b, cointegration pairs trading' },
  // ---------- Floor 2: ICT / SMC ----------
  { id: 'sweep', floor: 'ict', name: 'Liquidity sweeps', analyst: 'Dana', hue: 45,
    rule: 'Price trades through a marked pool (PDH/PDL, Asia and London highs and lows) and a body closes back inside within three candles: turtle soup.',
    source: 'Playbook Part 3, liquidity pools' },
  { id: 'mss', floor: 'ict', name: 'Market structure', analyst: 'Omar', hue: 340,
    rule: 'A sweep of a recent swing, then within 30 minutes a displacement body (≥ 1 × ATR14) closes through the opposite swing and leaves an FVG. Entry at the gap CE.',
    source: 'Playbook Part 4, MSS with displacement' },
  { id: 'fvg', floor: 'ict', name: 'Fair value gaps', analyst: 'Lena', hue: 190,
    rule: 'Displacement FVG in the direction of the daily draw. Alert on the first return into the gap; entry at the consequent encroachment (50%).',
    source: 'Playbook Part 5, fair value gaps' },
  { id: 'silver', floor: 'ict', name: 'Silver Bullet', analyst: 'Felix', hue: 55,
    rule: 'Inside 3–4, 10–11 and 14–15 NY: price takes the prior 30-minute high or low, then leaves an FVG toward the draw. Only if the next pool is at least 2R away.',
    source: 'Playbook Part 11, Silver Bullet', windows: [['03:00', '04:00'], ['10:00', '11:00'], ['14:00', '15:00']] },
  { id: 'smt', floor: 'ict', name: 'SMT divergence', analyst: 'Aisha', hue: 300,
    rule: 'Correlated pairs disagree at a swing: one sweeps its low (or high) and the other fails to confirm. Context alert for a reversal.',
    source: 'Playbook Part 9, SMT divergence' },
  { id: 'aplus', floor: 'ict', name: 'A+ model', analyst: 'Victor', hue: 140,
    rule: 'Daily draw, sweep on the right side of the midnight open, displacement MSS with FVG, OTE limit at 0.705, stop 4 ticks past the sweep, TP1 ≥ 2R. SMT decides A+ vs A.',
    source: 'Playbook Part 12, the 13 rules' },
];
