// Static scene art: sky, the tower, the lobby, office backdrops. Animated with CSS + app.js.
import { ny } from './time.js';

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export function skyAt(t = Date.now()) {
  const h = ny(t).hh + ny(t).mm / 60;
  if (h >= 7 && h < 16.5) return { top: '#3570b8', bot: '#9fcbf0', stars: 0, lit: 0.35, sun: true, name: 'day' };
  if (h >= 16.5 && h < 18.5) return { top: '#272a5c', bot: '#f07c4f', stars: 0.3, lit: 0.7, sun: true, name: 'dusk' };
  if (h >= 5.5 && h < 7) return { top: '#1d2c5e', bot: '#f2a065', stars: 0.3, lit: 0.6, sun: true, name: 'dawn' };
  return { top: '#040812', bot: '#17264a', stars: 1, lit: 1, sun: false, name: 'night' };
}

function skyline(y0, hMin, hMax, fill, winCol, count) {
  let x = -20, s = '';
  while (x < 1620) {
    const w = 40 + rnd() * 80, h = hMin + rnd() * (hMax - hMin);
    s += `<rect x="${x.toFixed(0)}" y="${(y0 - h).toFixed(0)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}" fill="${fill}"/>`;
    for (let k = 0; k < count; k++) {
      const wx = x + 6 + rnd() * (w - 12), wy = y0 - h + 8 + rnd() * (h - 16);
      s += `<rect class="${rnd() > 0.85 ? 'flick' : ''}" style="animation-delay:${(rnd() * 9).toFixed(1)}s" x="${wx.toFixed(0)}" y="${wy.toFixed(0)}" width="3" height="4" fill="${winCol}"/>`;
    }
    x += w + 2 + rnd() * 10;
  }
  return s;
}

export const TOWER = { x: 560, w: 480, floors: { ph: [120, 162], 3: [724, 756], 2: [756, 788], 1: [788, 820] } };

export function buildingSVG() {
  seed = 11;
  const sky = skyAt(), X = TOWER.x, W = TOWER.w;
  let stars = '';
  for (let k = 0; k < 90; k++) stars += `<circle class="twinkle" style="animation-delay:${(rnd() * 6).toFixed(1)}s" cx="${(rnd() * 1600).toFixed(0)}" cy="${(rnd() * 520).toFixed(0)}" r="${(rnd() * 1.3 + 0.3).toFixed(1)}" fill="#fff"/>`;
  // ordinary floors: window grid
  let wins = '';
  const cols = 14, cw = W / cols;
  for (let y = 162; y < 700; y += 20) for (let c = 0; c < cols; c++) {
    const lit = rnd() < 0.28 * sky.lit + 0.05;
    wins += `<rect class="${lit && rnd() > 0.7 ? 'flick' : ''}" style="animation-delay:${(rnd() * 12).toFixed(1)}s" x="${(X + c * cw + 4).toFixed(1)}" y="${y + 4}" width="${(cw - 8).toFixed(1)}" height="12" fill="${lit ? (rnd() > 0.5 ? '#ffd98a' : '#cfe6ff') : 'rgba(10,20,40,.55)'}" opacity="${lit ? 0.85 : 1}"/>`;
  }
  const band = (id, [a, b], label, sub) => {
    let w = '', ppl = '';
    for (let c = 0; c < cols; c++) w += `<rect x="${(X + c * cw + 3).toFixed(1)}" y="${a + 4}" width="${(cw - 6).toFixed(1)}" height="${b - a - 8}" fill="url(#litWin)"/>`;
    for (let k = 0; k < 7; k++) {
      const px = X + 20 + rnd() * (W - 60);
      ppl += `<g class="walker" style="animation-duration:${(8 + rnd() * 10).toFixed(1)}s;animation-delay:-${(rnd() * 10).toFixed(1)}s;--dx:${(rnd() * 160 - 80).toFixed(0)}px"><circle cx="${px.toFixed(0)}" cy="${b - 16}" r="3.4" fill="#2a1e1a" opacity=".75"/><rect x="${(px - 4).toFixed(0)}" y="${b - 13}" width="8" height="10" rx="3" fill="#2a1e1a" opacity=".75"/></g>`;
    }
    return `<g class="fband" data-go="${id}" tabindex="0" role="button" aria-label="Go to ${label}">
      <rect x="${X}" y="${a}" width="${W}" height="${b - a}" fill="#0b1320"/>${w}${ppl}
      <rect class="alarm" x="${X}" y="${a}" width="${W}" height="${b - a}" fill="#ff3344" opacity="0"/>
      <rect class="hover" x="${X}" y="${a}" width="${W}" height="${b - a}" fill="none" stroke="#9fd0ff" stroke-width="2" opacity="0"/>
      <text x="${X + 10}" y="${(a + b) / 2 + 5}" class="band-txt">${label}</text><text x="${X + W - 10}" y="${(a + b) / 2 + 5}" class="band-sub" text-anchor="end">${sub}</text></g>`;
  };
  let cars = '';
  const carCol = ['#d94848', '#e0e0e0', '#3a6ea5', '#f2c94c', '#2b2b2b', '#58a55c'];
  for (let k = 0; k < 7; k++) {
    const dir = k % 2 ? 'rtl' : 'ltr', y = dir === 'ltr' ? 948 : 918, col = carCol[k % carCol.length];
    cars += `<g class="car ${dir}" style="animation-duration:${(7 + rnd() * 8).toFixed(1)}s;animation-delay:-${(rnd() * 12).toFixed(1)}s">
      <rect x="0" y="${y}" width="58" height="16" rx="6" fill="${col}"/><rect x="12" y="${y - 9}" width="32" height="12" rx="5" fill="${col}"/><rect x="16" y="${y - 7}" width="24" height="8" rx="3" fill="#9cc7e8" opacity=".7"/>
      <circle cx="13" cy="${y + 16}" r="5" fill="#111"/><circle cx="45" cy="${y + 16}" r="5" fill="#111"/>
      <path d="${dir === 'ltr' ? `M58 ${y + 5} l70 -8 v22z` : `M0 ${y + 5} l-70 -8 v22z`}" fill="url(#beam)" opacity="${sky.lit}"/></g>`;
  }
  let lamps = '';
  for (let x = 80; x < 1600; x += 220) lamps += `<rect x="${x}" y="830" width="4" height="62" fill="#1c222b"/><rect x="${x - 10}" y="828" width="24" height="5" rx="2" fill="#1c222b"/><circle cx="${x + 2}" cy="838" r="38" fill="url(#lampGlow)" opacity="${sky.lit}"/>`;
  return `<svg class="city" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMax slice" aria-hidden="false">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky.top}"/><stop offset="1" stop-color="${sky.bot}"/></linearGradient>
    <linearGradient id="glass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#16223a"/><stop offset=".55" stop-color="#22324f"/><stop offset="1" stop-color="#0f1728"/></linearGradient>
    <linearGradient id="litWin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe7a8"/><stop offset="1" stop-color="#f3b860"/></linearGradient>
    <linearGradient id="phWin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset="1" stop-color="#e8a948"/></linearGradient>
    <radialGradient id="lampGlow"><stop offset="0" stop-color="#ffd98a" stop-opacity=".55"/><stop offset="1" stop-color="#ffd98a" stop-opacity="0"/></radialGradient>
    <linearGradient id="beam" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff6c8" stop-opacity=".55"/><stop offset="1" stop-color="#fff6c8" stop-opacity="0"/></linearGradient>
    <clipPath id="tickClip"><rect x="${X}" y="700" width="${W}" height="24"/></clipPath>
  </defs>
  <rect width="1600" height="1000" fill="url(#sky)"/>
  <g opacity="${sky.stars}">${stars}</g>
  ${sky.sun ? `<circle cx="1320" cy="${sky.name === 'day' ? 140 : 460}" r="46" fill="#fff1c2" opacity=".85"/>` : '<circle cx="1320" cy="150" r="30" fill="#f3f0e6"/><circle cx="1332" cy="142" r="28" fill="' + sky.top + '"/>'}
  <g class="clouds"><ellipse class="cloud" cx="200" cy="160" rx="120" ry="22" fill="#fff" opacity=".07"/><ellipse class="cloud c2" cx="1000" cy="90" rx="160" ry="20" fill="#fff" opacity=".06"/></g>
  <g opacity=".75">${skyline(890, 180, 430, '#0c1426', '#ffd98a', 6)}</g>
  <g>${skyline(890, 90, 260, '#0a0f1c', '#cfe6ff', 4)}</g>
  <!-- tower -->
  <path d="M${X + 40} 120 L${X + 90} 60 L${X + W - 90} 60 L${X + W - 40} 120Z" fill="#0f1728"/>
  <rect x="${X + W / 2 - 3}" y="6" width="6" height="56" fill="#1c2638"/><circle class="beacon-light" cx="${X + W / 2}" cy="6" r="5" fill="#ff3344"/>
  <text x="${X + W / 2}" y="104" text-anchor="middle" class="crown-txt">QUANT OFFICE</text>
  <rect x="${X}" y="120" width="${W}" height="770" fill="url(#glass)"/>
  ${wins}
  <rect x="${X - 3}" y="60" width="3" height="830" fill="#9fd0ff" opacity=".35"/><rect x="${X + W}" y="60" width="3" height="830" fill="#9fd0ff" opacity=".2"/>
  <path d="M${X + 40} 120 L${X + 90} 60 L${X + W - 90} 60 L${X + W - 40} 120" fill="none" stroke="#ffd98a" stroke-width="2" opacity=".7"/>
  <!-- penthouse -->
  <g class="fband ph" data-go="ph" tabindex="0" role="button" aria-label="Go to the VP office">
    <rect x="${X}" y="120" width="${W}" height="42" fill="#1a1508"/>
    ${Array.from({ length: 7 }, (_, c) => `<rect x="${X + c * W / 7 + 4}" y="124" width="${W / 7 - 8}" height="34" fill="url(#phWin)"/>`).join('')}
    <rect class="alarm" x="${X}" y="120" width="${W}" height="42" fill="#ffcc33" opacity="0"/>
    <rect class="hover" x="${X}" y="120" width="${W}" height="42" fill="none" stroke="#ffe08a" stroke-width="2" opacity="0"/>
    <text x="${X + 10}" y="147" class="band-txt dark">PH · VP office</text><text x="${X + W - 10}" y="147" class="band-sub dark" text-anchor="end" id="phSub">calls 60%+ only</text>
  </g>
  <!-- LED ticker -->
  <rect x="${X}" y="700" width="${W}" height="24" fill="#050608"/>
  <g clip-path="url(#tickClip)"><g id="tickG"><text id="tickT" x="${X}" y="717" class="tick-txt"></text></g></g>
  ${band('board', TOWER.floors[3], '3 · Trade board', 'every setup posted')}
  ${band('ict', TOWER.floors[2], '2 · ICT / SMC floor', '6 desks')}
  ${band('quant', TOWER.floors[1], '1 · Quant floor', '6 desks')}
  <!-- lobby -->
  <g class="fband" data-go="lobby" tabindex="0" role="button" aria-label="Enter the lobby">
    <rect x="${X}" y="820" width="${W}" height="70" fill="#d7c9a8" opacity=".15"/>
    <rect x="${X + 6}" y="824" width="${W - 12}" height="62" fill="#ffe9b8" opacity=".55"/>
    <rect x="${X + W / 2 - 60}" y="836" width="120" height="54" fill="#1a1f27"/><rect x="${X + W / 2 - 56}" y="840" width="54" height="50" fill="#ffefc8" opacity=".8"/><rect x="${X + W / 2 + 2}" y="840" width="54" height="50" fill="#ffefc8" opacity=".8"/>
    <rect x="${X + W / 2 - 90}" y="826" width="180" height="10" fill="#0e1218"/><text x="${X + W / 2}" y="834.5" text-anchor="middle" class="canopy-txt">ENTRANCE</text>
    <rect class="hover" x="${X}" y="820" width="${W}" height="70" fill="none" stroke="#9fd0ff" stroke-width="2" opacity="0"/>
  </g>
  <rect x="0" y="890" width="1600" height="110" fill="#14171c"/>
  <rect x="0" y="888" width="1600" height="6" fill="#2a2f37"/>
  ${Array.from({ length: 20 }, (_, k) => `<rect x="${k * 84}" y="934" width="42" height="3" fill="#cfcfcf" opacity=".35"/>`).join('')}
  ${lamps}
  ${cars}
  </svg>`;
}

export function windowStrip(id) {
  seed = id.length * 977;
  const sky = skyAt();
  let s = '';
  for (let k = 0; k < 6; k++) s += `<rect x="${k * 200 + 8}" y="8" width="184" height="164" fill="url(#ws${id})"/>`;
  return `<svg class="backdrop" viewBox="0 0 1200 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id="ws${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky.top}"/><stop offset="1" stop-color="${sky.bot}"/></linearGradient>
    <clipPath id="wc${id}">${s}</clipPath></defs>
    <rect width="1200" height="180" fill="#1a1e24"/>${s}
    <g clip-path="url(#wc${id})" opacity=".95">${skyline(180, 40, 150, '#0b1222', '#ffd98a', 5)}</g>
    ${Array.from({ length: 7 }, (_, k) => `<rect x="${k * 200}" y="0" width="8" height="180" fill="#2a2f37"/>`).join('')}
    <rect y="0" width="1200" height="8" fill="#2a2f37"/><rect y="172" width="1200" height="8" fill="#2a2f37"/>
  </svg>`;
}

export function lobbySVG() {
  seed = 99;
  const elev = [1020, 1220, 1420].map((x, k) => `<g class="elev" style="--d:${k * 7 + 3}s">
      <rect x="${x - 10}" y="170" width="160" height="300" fill="#0d0d0d"/><rect x="${x}" y="178" width="140" height="292" fill="#ffe9b8" opacity=".6"/>
      <rect class="edoor l" x="${x}" y="178" width="70" height="292" fill="url(#steel)"/><rect class="edoor r" x="${x + 70}" y="178" width="70" height="292" fill="url(#steel)"/>
      <rect x="${x + 40}" y="138" width="60" height="26" rx="4" fill="#050505"/><text x="${x + 70}" y="157" text-anchor="middle" class="elev-num" data-ev="${k}">G</text></g>`).join('');
  let walkers = '';
  const cols = ['#2f6fa3', '#b8483c', '#2f8a6a', '#7a4fb0', '#b8952e', '#3d4f9a'];
  for (let k = 0; k < 6; k++) {
    const y = 488 + rnd() * 70, sc = 0.8 + (y - 488) / 140, c = cols[k];
    walkers += `<g class="lobby-walker ${k % 2 ? 'back' : ''}" style="animation-duration:${(14 + rnd() * 12).toFixed(1)}s;animation-delay:-${(rnd() * 20).toFixed(1)}s"><g transform="translate(0 ${y.toFixed(0)}) scale(${sc.toFixed(2)})">
      <circle cx="0" cy="-92" r="11" fill="#2a1e1a"/><rect x="-13" y="-80" width="26" height="44" rx="10" fill="${c}"/><rect class="leg1" x="-10" y="-40" width="8" height="40" rx="4" fill="#1d2330"/><rect class="leg2" x="2" y="-40" width="8" height="40" rx="4" fill="#1d2330"/>
      ${k % 3 === 0 ? '<rect x="12" y="-60" width="14" height="18" rx="2" fill="#4a3a2c"/>' : ''}</g></g>`;
  }
  return `<svg class="lobby-art" viewBox="0 0 1600 600" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
    <defs><linearGradient id="marble" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2e2b27"/><stop offset="1" stop-color="#1c1a18"/></linearGradient>
    <linearGradient id="steel" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6f7680"/><stop offset=".5" stop-color="#c3cad2"/><stop offset="1" stop-color="#6f7680"/></linearGradient>
    <linearGradient id="floorG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4239"/><stop offset="1" stop-color="#1a1715"/></linearGradient>
    <radialGradient id="chand"><stop offset="0" stop-color="#ffe3a0" stop-opacity=".5"/><stop offset="1" stop-color="#ffe3a0" stop-opacity="0"/></radialGradient></defs>
    <rect width="1600" height="470" fill="url(#marble)"/>
    ${Array.from({ length: 16 }, (_, k) => `<path d="M${k * 110} 0 q30 140 -10 470" stroke="#fff" stroke-opacity=".035" fill="none"/>`).join('')}
    <rect y="0" width="1600" height="14" fill="#c9a86a" opacity=".5"/>
    ${[560, 900].map(x => `<circle cx="${x}" cy="60" r="140" fill="url(#chand)"/><rect x="${x - 2}" y="0" width="4" height="40" fill="#8a7550"/><ellipse cx="${x}" cy="48" rx="34" ry="10" fill="#e8cf8e"/>`).join('')}
    <g><rect x="560" y="110" width="360" height="200" rx="10" fill="#0a0c10" stroke="#3a3f47" stroke-width="6"/>
      <text x="740" y="160" text-anchor="middle" class="wall-title">MARKETS TODAY</text>
      <g id="lobbyBoard"></g></g>
    ${elev}
    <rect x="0" y="470" width="1600" height="130" fill="url(#floorG)"/>
    ${Array.from({ length: 9 }, (_, k) => `<path d="M${800 + (k - 4) * 60} 470 L${800 + (k - 4) * 260} 600" stroke="#fff" stroke-opacity=".04"/>`).join('')}
    <g><rect x="120" y="350" width="360" height="120" rx="10" fill="#20252c"/><rect x="120" y="344" width="360" height="12" rx="5" fill="#c9a86a"/><text x="300" y="420" text-anchor="middle" class="desk-logo">QUANT OFFICE</text>
      <g transform="translate(300 300)"><circle cx="0" cy="-12" r="22" fill="#d9a77f"/><path d="M-22 -22 Q0 -46 22 -22 Q24 -6 20 0 L-20 0 Q-24 -6 -22 -22Z" fill="#3a2316"/><circle cx="-7" cy="-10" r="2.5" fill="#1a1a1a"/><circle cx="7" cy="-10" r="2.5" fill="#1a1a1a"/><path d="M-6 0 Q0 5 6 0" stroke="#7a3b2e" stroke-width="2" fill="none"/><path d="M-36 44 Q-34 14 0 12 Q34 14 36 44Z" fill="#1e2a44"/><rect class="recep-arm" x="18" y="22" width="22" height="9" rx="4" fill="#1e2a44"/></g></g>
    <g><rect x="40" y="380" width="40" height="90" rx="6" fill="#3b2e25"/><circle cx="60" cy="350" r="40" fill="#2f6b45"/><circle cx="38" cy="330" r="26" fill="#3d8a58"/><circle cx="84" cy="334" r="24" fill="#357a4e"/></g>
    <g><rect x="920" y="400" width="40" height="70" rx="6" fill="#3b2e25"/><circle cx="940" cy="372" r="34" fill="#2f6b45"/><circle cx="922" cy="354" r="22" fill="#3d8a58"/></g>
    ${walkers}
  </svg>`;
}
