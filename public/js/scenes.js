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

export const TOWER = { x: 560, w: 480, floors: { ph: [120, 162], 7: [610, 640], 6: [640, 670], 5: [670, 700], 4: [700, 730], 3: [730, 760], 2: [760, 790], 1: [790, 820] } };

export function buildingSVG() {
  seed = 11;
  const sky = skyAt(), X = TOWER.x, W = TOWER.w, F = TOWER.floors;
  let stars = '';
  for (let k = 0; k < 60; k++) stars += `<circle class="twinkle" style="animation-delay:${(rnd() * 6).toFixed(1)}s" cx="${(rnd() * 1600).toFixed(0)}" cy="${(rnd() * 460).toFixed(0)}" r="${(rnd() * 1 + 0.3).toFixed(1)}" fill="#fff" opacity=".8"/>`;
  // facade: limestone piers with recessed glass; warm offices lit at random
  const bays = 12, bw = W / bays;
  const piers = Array.from({ length: bays + 1 }, (_, k) => `<rect x="${(X + k * bw - 5).toFixed(1)}" y="162" width="10" height="658" fill="url(#pier)"/>`).join('');
  let wins = '';
  for (let y = 166; y < 582; y += 18) for (let c = 0; c < bays; c++) {
    const lit = rnd() < 0.22 * sky.lit + 0.05;
    wins += `<rect class="${lit && rnd() > 0.75 ? 'flick' : ''}" style="animation-delay:${(rnd() * 12).toFixed(1)}s" x="${(X + c * bw + 8).toFixed(1)}" y="${y}" width="${(bw - 16).toFixed(1)}" height="12" fill="${lit ? 'url(#warm)' : 'url(#dark)'}"/>`;
  }
  const spandrels = Array.from({ length: 24 }, (_, k) => `<rect x="${X}" y="${178 + k * 18}" width="${W}" height="2" fill="#000" opacity=".35"/>`).join('');
  const band = (id, [a, b], n, label, sub) => {
    let w = '', ppl = '';
    for (let c = 0; c < bays; c++) w += `<rect x="${(X + c * bw + 8).toFixed(1)}" y="${a + 4}" width="${(bw - 16).toFixed(1)}" height="${b - a - 8}" fill="url(#office)"/>`;
    for (let k = 0; k < 5; k++) {
      const px = X + 30 + rnd() * (W - 70);
      ppl += `<g class="walker" style="animation-duration:${(9 + rnd() * 10).toFixed(1)}s;animation-delay:-${(rnd() * 10).toFixed(1)}s;--dx:${(rnd() * 140 - 70).toFixed(0)}px"><circle cx="${px.toFixed(0)}" cy="${b - 15}" r="3" fill="#2a1f18" opacity=".7"/><rect x="${(px - 3.5).toFixed(0)}" y="${b - 12}" width="7" height="9" rx="3" fill="#2a1f18" opacity=".7"/></g>`;
    }
    return `<g class="fband" data-go="${id}" data-n="${n}" tabindex="0" role="button" aria-label="Floor ${n}, ${label}">
      <rect x="${X}" y="${a}" width="${W}" height="${b - a}" fill="#0d1420"/>${w}${ppl}
      <rect class="hover" x="${X - 2}" y="${a}" width="${W + 4}" height="${b - a}" fill="rgba(201,169,106,.12)" stroke="#d8bd84" stroke-width="1.5" opacity="0"/>
      <g class="plaque"><rect x="${X - 44}" y="${a + 5}" width="34" height="${b - a - 10}" rx="3" fill="#0b111b" stroke="#8c7347"/><text x="${X - 27}" y="${(a + b) / 2 + 5}" text-anchor="middle" class="fl-num">${n}</text></g>
      <circle class="alarm-dot" cx="${X + W + 16}" cy="${(a + b) / 2}" r="4.5" fill="#e8c87a"/>
      <text x="${X + W + 28}" y="${(a + b) / 2 + 4}" class="fl-name">${label}</text></g>`;
  };
  let cars = '';
  const carCol = ['#1d2533', '#5a5f66', '#0f1a2b', '#7a6a55', '#2b2b2b', '#c9c6be'];
  for (let k = 0; k < 6; k++) {
    const dir = k % 2 ? 'rtl' : 'ltr', y = dir === 'ltr' ? 950 : 922, col = carCol[k % carCol.length];
    cars += `<g class="car ${dir}" style="animation-duration:${(9 + rnd() * 8).toFixed(1)}s;animation-delay:-${(rnd() * 12).toFixed(1)}s">
      <rect x="0" y="${y}" width="66" height="14" rx="5" fill="${col}"/><path d="M14 ${y} l8 -10 h24 l10 10z" fill="${col}"/><path d="M18 ${y - 1} l6 -7 h20 l7 7z" fill="#9cb6cc" opacity=".45"/>
      <circle cx="15" cy="${y + 14}" r="5" fill="#0a0a0a"/><circle cx="51" cy="${y + 14}" r="5" fill="#0a0a0a"/>
      <path d="${dir === 'ltr' ? `M66 ${y + 5} l80 -8 v22z` : `M0 ${y + 5} l-80 -8 v22z`}" fill="url(#beam)" opacity="${sky.lit * 0.8}"/></g>`;
  }
  let lamps = '';
  for (let x = 90; x < 1600; x += 240) lamps += `<rect x="${x}" y="828" width="3" height="64" fill="#11151b"/><path d="M${x - 8} 828 h19 l-4 -8 h-11z" fill="#1a1f26"/><circle cx="${x + 1.5}" cy="832" r="44" fill="url(#lampGlow)" opacity="${sky.lit * 0.8}"/>`;
  const flag = (x, col, d) => `<g><rect x="${x}" y="760" width="3" height="70" fill="#b9b2a2"/><path class="flag" style="animation-delay:${d}s" d="M${x + 3} 762 q16 -4 30 2 q-2 9 0 18 q-14 -6 -30 -2z" fill="${col}"/></g>`;
  const t1 = 120, t2 = 82, t3 = 52;
  return `<svg class="city" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMax slice">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky.name === 'day' ? '#4a6f99' : sky.name === 'night' ? '#050a16' : '#1d2547'}"/><stop offset=".7" stop-color="${sky.name === 'day' ? '#a9c3db' : sky.name === 'night' ? '#121d36' : '#8a5a55'}"/><stop offset="1" stop-color="${sky.name === 'day' ? '#d8e2ea' : sky.name === 'night' ? '#1c2a45' : '#d29a6a'}"/></linearGradient>
    <linearGradient id="pier" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8f8778"/><stop offset=".45" stop-color="#ddd5c4"/><stop offset="1" stop-color="#9c9483"/></linearGradient>
    <linearGradient id="stone" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8b8374"/><stop offset=".5" stop-color="#cfc6b3"/><stop offset="1" stop-color="#7d7667"/></linearGradient>
    <linearGradient id="granite" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#26272a"/><stop offset="1" stop-color="#121315"/></linearGradient>
    <linearGradient id="brass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7a5e2e"/><stop offset=".5" stop-color="#e6cb8c"/><stop offset="1" stop-color="#7a5e2e"/></linearGradient>
    <linearGradient id="warm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9bd"/><stop offset="1" stop-color="#d9a45c"/></linearGradient>
    <linearGradient id="dark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b2a40"/><stop offset="1" stop-color="#0c1421"/></linearGradient>
    <linearGradient id="office" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff1d2"/><stop offset=".6" stop-color="#eac58a"/><stop offset="1" stop-color="#b48a52"/></linearGradient>
    <linearGradient id="phWin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6d8"/><stop offset="1" stop-color="#e2b467"/></linearGradient>
    <linearGradient id="uplight" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ffe3a6" stop-opacity=".55"/><stop offset="1" stop-color="#ffe3a6" stop-opacity="0"/></linearGradient>
    <radialGradient id="lampGlow"><stop offset="0" stop-color="#ffdca0" stop-opacity=".5"/><stop offset="1" stop-color="#ffdca0" stop-opacity="0"/></radialGradient>
    <radialGradient id="doorGlow"><stop offset="0" stop-color="#ffe2a8" stop-opacity=".55"/><stop offset="1" stop-color="#ffe2a8" stop-opacity="0"/></radialGradient>
    <linearGradient id="beam" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff6c8" stop-opacity=".45"/><stop offset="1" stop-color="#fff6c8" stop-opacity="0"/></linearGradient>
    <linearGradient id="sweep" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".09"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <clipPath id="tickClip"><rect x="${X + 10}" y="588" width="${W - 20}" height="20"/></clipPath>
    <clipPath id="towerClip"><rect x="${X}" y="${t3}" width="${W}" height="${820 - t3}"/></clipPath>
  </defs>
  <rect width="1600" height="1000" fill="url(#sky)"/>
  <g opacity="${sky.stars}">${stars}</g>
  ${sky.sun ? `<circle cx="1330" cy="${sky.name === 'day' ? 150 : 470}" r="40" fill="#fff3d6" opacity=".7"/>` : '<circle cx="1330" cy="150" r="26" fill="#efeadc" opacity=".9"/><circle cx="1341" cy="143" r="24" fill="#08101f"/>'}
  <g opacity=".55">${skyline(890, 200, 460, '#16203a', '#e9c98d', 4)}</g>
  <g opacity=".9">${skyline(890, 110, 280, '#0c1324', '#d7e3f2', 3)}</g>
  <!-- up-lighting on the facade -->
  <rect x="${X - 40}" y="${t3}" width="${W + 80}" height="${820 - t3}" fill="url(#uplight)" opacity="${0.25 + sky.lit * 0.2}"/>
  <!-- art deco crown: three setbacks and a spire -->
  <rect x="${X + W / 2 - 2}" y="0" width="4" height="${t3 - 18}" fill="url(#brass)"/><circle class="beacon-light" cx="${X + W / 2}" cy="2" r="3.5" fill="#ff4d4d"/>
  <path d="M${X + 200} ${t3} L${X + W / 2} ${t3 - 22} L${X + W - 200} ${t3}Z" fill="url(#brass)" opacity=".9"/>
  <rect x="${X + 200}" y="${t3}" width="${W - 400}" height="${t2 - t3}" fill="url(#stone)"/>
  ${Array.from({ length: 7 }, (_, k) => `<rect x="${X + 212 + k * (W - 424) / 6.6}" y="${t3 + 6}" width="8" height="${t2 - t3 - 6}" fill="url(#brass)" opacity=".85"/>`).join('')}
  <rect x="${X + 120}" y="${t2}" width="${W - 240}" height="${t1 - t2}" fill="url(#stone)"/>
  ${Array.from({ length: 10 }, (_, k) => `<rect x="${X + 134 + k * (W - 268) / 9.4}" y="${t2 + 8}" width="14" height="${t1 - t2 - 12}" fill="url(#warm)" opacity="${0.55 + sky.lit * 0.35}"/>`).join('')}
  <rect x="${X + 120}" y="${t2 - 3}" width="${W - 240}" height="3" fill="url(#brass)"/><rect x="${X + 200}" y="${t3 - 3}" width="${W - 400}" height="3" fill="url(#brass)"/>
  ${Array.from({ length: 9 }, (_, k) => `<circle class="roof-light" style="animation-delay:${(k * 0.35).toFixed(2)}s" cx="${X + 130 + k * (W - 260) / 8}" cy="${t2 - 7}" r="2" fill="#ffe7b0"/>`).join('')}
  <!-- penthouse -->
  <g class="fband ph" data-go="ph" data-n="PH" tabindex="0" role="button" aria-label="Penthouse, VP office">
    <rect x="${X}" y="${t1}" width="${W}" height="42" fill="#17120a"/>
    ${Array.from({ length: 8 }, (_, c) => `<rect x="${X + c * W / 8 + 6}" y="${t1 + 4}" width="${W / 8 - 12}" height="34" fill="url(#phWin)"/>`).join('')}
    <rect x="${X}" y="${t1 - 2}" width="${W}" height="3" fill="url(#brass)"/><rect x="${X}" y="${t1 + 41}" width="${W}" height="3" fill="url(#brass)"/>
    <rect class="hover" x="${X - 2}" y="${t1}" width="${W + 4}" height="42" fill="rgba(201,169,106,.12)" stroke="#d8bd84" stroke-width="1.5" opacity="0"/>
    <g class="plaque"><rect x="${X - 44}" y="${t1 + 6}" width="34" height="30" rx="3" fill="#0b111b" stroke="#8c7347"/><text x="${X - 27}" y="${t1 + 26}" text-anchor="middle" class="fl-num">PH</text></g>
    <circle class="alarm-dot" cx="${X + W + 16}" cy="${t1 + 21}" r="4.5" fill="#e8c87a"/><text x="${X + W + 28}" y="${t1 + 25}" class="fl-name">VP office</text>
  </g>
  <!-- shaft -->
  <rect x="${X}" y="162" width="${W}" height="658" fill="#0e1724"/>
  ${wins}${spandrels}
  ${band('shot', F[7], '7', 'Shot Caller', '')}
  ${band('ceo', F[6], '6', 'CEO office', '')}
  ${band('log', F[5], '5', 'Trade log', '')}
  ${band('lab', F[4], '4', 'Research lab', '')}
  ${band('board', F[3], '3', 'Trade board', '')}
  ${band('ict', F[2], '2', 'ICT / SMC', '')}
  ${band('quant', F[1], '1', 'Quant floor', '')}
  ${[640, 670, 700, 730, 760, 790].map(y => `<rect x="${X}" y="${y - 1}" width="${W}" height="2" fill="#7d7464" opacity=".7"/>`).join('')}
  ${piers}
  <rect x="${X - 6}" y="162" width="12" height="658" fill="url(#stone)"/><rect x="${X + W - 6}" y="162" width="12" height="658" fill="url(#stone)"/>
  <!-- LED ribbon -->
  <rect x="${X}" y="584" width="${W}" height="28" fill="#06080c"/><rect x="${X}" y="583" width="${W}" height="2" fill="url(#brass)"/><rect x="${X}" y="611" width="${W}" height="2" fill="url(#brass)"/>
  <g clip-path="url(#tickClip)"><g id="tickG"><text id="tickT" x="${X + 10}" y="603" class="tick-txt"></text></g></g>
  <g clip-path="url(#towerClip)" pointer-events="none"><rect class="glass-sweep" x="${X - 300}" y="${t3}" width="200" height="800" fill="url(#sweep)" transform="skewX(-12)"/></g>
  <!-- podium and entrance -->
  <g class="fband" data-go="lobby" data-n="G" tabindex="0" role="button" aria-label="Enter the lobby">
    <rect x="${X - 30}" y="820" width="${W + 60}" height="70" fill="url(#granite)"/>
    <rect x="${X - 30}" y="818" width="${W + 60}" height="4" fill="url(#brass)"/>
    <text x="${X + W / 2}" y="842" text-anchor="middle" class="engrave">QUANT OFFICE</text>
    <ellipse cx="${X + W / 2}" cy="880" rx="200" ry="40" fill="url(#doorGlow)"/>
    <path d="M${X + W / 2 - 70} 890 V862 Q${X + W / 2} 846 ${X + W / 2 + 70} 862 V890Z" fill="#ffe6b5" opacity=".85"/>
    <path d="M${X + W / 2 - 70} 890 V862 Q${X + W / 2} 846 ${X + W / 2 + 70} 862 V890" fill="none" stroke="url(#brass)" stroke-width="4"/>
    ${[-46, -16, 16, 46].map(dx => `<rect x="${X + W / 2 + dx - 1}" y="858" width="2" height="32" fill="#8c7347"/>`).join('')}
    ${[-1, 1].map(sd => Array.from({ length: 4 }, (_, k) => `<rect x="${X + W / 2 + sd * (110 + k * 56) - 18}" y="852" width="36" height="38" fill="#f1d8a6" opacity=".55"/><rect x="${X + W / 2 + sd * (110 + k * 56) - 18}" y="850" width="36" height="2" fill="url(#brass)"/>`).join('')).join('')}
    <rect class="hover" x="${X - 30}" y="820" width="${W + 60}" height="70" fill="none" stroke="#d8bd84" stroke-width="1.5" opacity="0"/>
  </g>
  <!-- B1 and P at street level -->
  <g class="fband" data-go="dir" data-n="B1" tabindex="0" role="button" aria-label="Down to B1, directory">
    <rect x="${X - 190}" y="852" width="130" height="38" rx="3" fill="#0b111b" stroke="#8c7347"/><path d="M${X - 180} 890 h18 v-7 h18 v-7 h18 v-7 h18" stroke="#6b6352" stroke-width="3" fill="none"/>
    <text x="${X - 95}" y="876" class="fl-name" text-anchor="start">B1</text><text x="${X - 125}" y="846" text-anchor="middle" class="fl-sub">DIRECTORY</text>
    <rect class="hover" x="${X - 190}" y="852" width="130" height="38" rx="3" fill="rgba(201,169,106,.12)" stroke="#d8bd84" stroke-width="1.5" opacity="0"/></g>
  <g class="fband" data-go="garage" data-n="P" tabindex="0" role="button" aria-label="P, garage">
    <rect x="${X + W + 60}" y="836" width="160" height="54" fill="url(#granite)" stroke="#3a3a3a"/><rect x="${X + W + 74}" y="852" width="132" height="38" fill="#050608"/>
    ${[0, 1, 2, 3].map(k => `<rect x="${X + W + 74}" y="${854 + k * 9}" width="132" height="1.5" fill="#2a2d33"/>`).join('')}
    <circle cx="${X + W + 90}" cy="826" r="13" fill="#0b111b" stroke="url(#brass)" stroke-width="2"/><text x="${X + W + 90}" y="832" text-anchor="middle" class="fl-num">P</text>
    <text x="${X + W + 110}" y="830" class="fl-sub">GARAGE</text>
    <rect class="hover" x="${X + W + 60}" y="836" width="160" height="54" fill="rgba(201,169,106,.12)" stroke="#d8bd84" stroke-width="1.5" opacity="0"/></g>
  <rect x="0" y="890" width="1600" height="110" fill="#101216"/>
  <rect x="0" y="888" width="1600" height="5" fill="#3a3b3f"/>
  <rect x="${X - 60}" y="890" width="${W + 120}" height="14" fill="#2a2b2f"/>
  ${Array.from({ length: 20 }, (_, k) => `<rect x="${k * 84}" y="936" width="40" height="2" fill="#d9d4c6" opacity=".25"/>`).join('')}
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
    <defs><linearGradient id="marble" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6d6456"/><stop offset=".5" stop-color="#8d8370"/><stop offset="1" stop-color="#5a5246"/></linearGradient>
    <linearGradient id="steel" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6e5530"/><stop offset=".48" stop-color="#e0c68e"/><stop offset=".52" stop-color="#b89a62"/><stop offset="1" stop-color="#6e5530"/></linearGradient>
    <linearGradient id="floorG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2722"/><stop offset="1" stop-color="#0d0c0b"/></linearGradient>
    <radialGradient id="chand"><stop offset="0" stop-color="#ffe3a0" stop-opacity=".5"/><stop offset="1" stop-color="#ffe3a0" stop-opacity="0"/></radialGradient></defs>
    <rect width="1600" height="470" fill="url(#marble)"/>
    ${Array.from({ length: 16 }, (_, k) => `<path d="M${k * 110} 0 q30 140 -10 470" stroke="#fff" stroke-opacity=".07" fill="none"/>`).join('')}
    ${Array.from({ length: 9 }, (_, k) => `<rect x="${k * 200 - 10}" y="14" width="22" height="456" fill="#4c4438" opacity=".55"/><rect x="${k * 200 - 2}" y="14" width="3" height="456" fill="#c9a96a" opacity=".35"/>`).join('')}
    <rect y="448" width="1600" height="22" fill="#3a332a"/><rect y="446" width="1600" height="3" fill="#c9a96a" opacity=".6"/>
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

// Overhead floor plan: desks seen from above, with carpet, walkways, plants and a meeting table.
export function planSVG(desks, floor) {
  seed = floor.length * 131;
  const W = 1200, H = 620, cols = 3, cw = 340, ch = 220, ox = 70, oy = 80;
  const carpet = { quant: '#1b2433', ict: '#241b2c', lab: '#16282a' }[floor] || '#1b2433';
  let grid = '';
  for (let x = 0; x < W; x += 40) grid += `<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="#fff" stroke-opacity=".025"/>`;
  for (let y = 0; y < H; y += 40) grid += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#fff" stroke-opacity=".025"/>`;
  const plant = (x, y, r = 22) => `<g><circle cx="${x}" cy="${y}" r="${r + 4}" fill="#3b2e25"/><circle cx="${x}" cy="${y}" r="${r}" fill="#2f6b45"/><circle cx="${x - r / 3}" cy="${y - r / 3}" r="${r / 2}" fill="#3d8a58"/><circle cx="${x + r / 3}" cy="${y + r / 4}" r="${r / 2.4}" fill="#357a4e"/></g>`;
  const desk = (d, k) => {
    const c = k % cols, r = Math.floor(k / cols), x = ox + c * (cw + 30), y = oy + r * (ch + 60);
    return `<g class="pdesk" data-desk3="${d.id}" tabindex="0" role="button" aria-label="${d.analyst}, ${d.name} desk" style="--h:${d.hue}">
      <rect class="pzone" x="${x}" y="${y}" width="${cw}" height="${ch}" rx="18"/>
      <g transform="translate(40 8)">
      <rect x="${x + 70}" y="${y + 40}" width="200" height="86" rx="10" fill="#6b4f36" stroke="#3a2a1c" stroke-width="3"/>
      <rect x="${x + 76}" y="${y + 46}" width="188" height="74" rx="8" fill="#7d5d40"/>
      <rect class="pmon" x="${x + 100}" y="${y + 50}" width="62" height="10" rx="3"/><rect class="pmon" x="${x + 178}" y="${y + 50}" width="62" height="10" rx="3"/>
      <rect x="${x + 140}" y="${y + 88}" width="60" height="16" rx="3" fill="#2a2f37"/><circle cx="${x + 228}" cy="${y + 96}" r="8" fill="#ddd"/><circle cx="${x + 228}" cy="${y + 96}" r="5" fill="#5a3a20"/>
      <rect x="${x + 90}" y="${y + 92}" width="34" height="24" rx="2" fill="#f3efe4" transform="rotate(-8 ${x + 107} ${y + 104})"/>
      <circle cx="${x + 170}" cy="${y + 150}" r="26" fill="#14171b"/>
      <g transform="translate(${x + 170} ${y + 146})">${d.person}</g>
      <circle class="pring" cx="${x + 170}" cy="${y + 146}" r="34"/></g>
      <text x="${x + 18}" y="${y + 28}" class="plabel">${d.analyst}</text><text x="${x + 18}" y="${y + 46}" class="psub">${d.name}</text>
      <rect x="${x + 18}" y="${y + 192}" width="120" height="6" rx="3" fill="#263042"/><rect class="pmeter" x="${x + 18}" y="${y + 192}" width="2" height="6" rx="3"/>
      <text x="${x + 150}" y="${y + 199}" class="pnote">…</text></g>`;
  };
  return `<svg class="plan-svg" viewBox="0 0 ${W} ${H}" role="group" aria-label="Overhead view of the floor">
    <rect width="${W}" height="${H}" fill="${carpet}"/>${grid}
    <rect x="0" y="0" width="${W}" height="16" fill="#2a2f37"/><rect x="0" y="0" width="16" height="${H}" fill="#2a2f37"/><rect x="${W - 16}" y="0" width="16" height="${H}" fill="#2a2f37"/><rect x="0" y="${H - 16}" width="${W}" height="16" fill="#2a2f37"/>
    ${Array.from({ length: 6 }, (_, k) => `<rect x="${60 + k * 190}" y="2" width="150" height="10" fill="#9fd0ff" opacity=".35"/>`).join('')}
    <rect x="20" y="${oy + ch + 8}" width="${W - 40}" height="44" fill="#fff" opacity=".03"/>
    ${desks.map(desk).join('')}
    ${plant(36, 40)}${plant(W - 36, 40)}${plant(36, H - 40)}${plant(W - 36, H - 40)}
    <g opacity=".85"><rect x="${W / 2 - 60}" y="${oy + ch + 14}" width="120" height="32" rx="16" fill="#3a3f47"/>${[-40, 0, 40].map(dx => `<circle cx="${W / 2 + dx}" cy="${oy + ch + 8}" r="6" fill="#14171b"/><circle cx="${W / 2 + dx}" cy="${oy + ch + 52}" r="6" fill="#14171b"/>`).join('')}</g>
    <g><rect x="${W - 130}" y="${oy + ch + 10}" width="90" height="40" rx="6" fill="#2a2f37"/><text x="${W - 85}" y="${oy + ch + 35}" text-anchor="middle" class="psub">coffee</text></g>
  </svg>`;
}

// ---------- 3D (isometric) desk floor ----------
// Grid units: gx runs down-right, gy runs down-left, gz is height. The camera looks from the front,
// so analysts sit with their backs to you, facing their screens.
const U = 54, OX = 9.6 * 0.866 * U + 40, OY = 3.4 * U + 20;
export const iso = (gx, gy, gz = 0) => [OX + (gx - gy) * 0.866 * U, OY + (gx + gy) * 0.5 * U - gz * U];
const P = pts => pts.map(p => iso(...p).map(v => v.toFixed(1)).join(',')).join(' ');
export const SCREENS = {}; // desk id -> affine map for its main screen
const FLOOR3D = { quant: ['#24324a', '#1c283c'], ict: ['#33263a', '#281d2e'], lab: ['#1f3533', '#182a28'] };
export function floor3dSVG(desks, floor, personSVG) {
  seed = floor.length * 71;
  const W = 13, D = 9.6, H = 3.1, [c1, c2] = FLOOR3D[floor] || FLOOR3D.quant;
  const sky = skyAt();
  let s = '';
  // back walls with windows
  const winL = [], winR = [];
  for (let k = 0; k < 6; k++) { const a = 0.4 + k * 2.1; winR.push(`<polygon points="${P([[a, 0, 0.9], [a + 1.8, 0, 0.9], [a + 1.8, 0, 2.8], [a, 0, 2.8]])}" fill="url(#iwin)"/>`); }
  for (let k = 0; k < 4; k++) { const a = 0.5 + k * 2.2; winL.push(`<polygon points="${P([[0, a, 0.9], [0, a + 1.9, 0.9], [0, a + 1.9, 2.8], [0, a, 2.8]])}" fill="url(#iwin2)"/>`); }
  let city = '';
  for (let k = 0; k < 26; k++) { const a = 0.4 + rnd() * 12.4, h = 0.2 + rnd() * 1.2; city += `<polygon points="${P([[a, 0, 0.9], [a + 0.5, 0, 0.9], [a + 0.5, 0, 0.9 + h], [a, 0, 0.9 + h]])}" fill="#0b1222" opacity=".9"/>`; }
  for (let k = 0; k < 40; k++) { const a = 0.4 + rnd() * 12.4, z = 1 + rnd() * 1.6; const [x, y] = iso(a, 0, z); city += `<rect class="${rnd() > 0.8 ? 'flick' : ''}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="2" height="3" fill="#ffd98a" opacity=".8"/>`; }
  s += `<polygon points="${P([[0, 0, 0], [W, 0, 0], [W, 0, H], [0, 0, H]])}" fill="#1a1f27"/>${winR.join('')}
    <g clip-path="url(#winclip)">${city}</g>
    ${Array.from({ length: 7 }, (_, k) => `<polygon points="${P([[0.3 + k * 2.1, 0, 0], [0.4 + k * 2.1, 0, 0], [0.4 + k * 2.1, 0, H], [0.3 + k * 2.1, 0, H]])}" fill="#2c3340"/>`).join('')}
    <polygon points="${P([[0, 0, 0], [0, D, 0], [0, D, H], [0, 0, H]])}" fill="#141920"/>${winL.join('')}
    <polygon points="${P([[0, 0, 0.75], [W, 0, 0.75], [W, 0, 0.9], [0, 0, 0.9]])}" fill="#4a3826"/>
    <polygon points="${P([[0, 0, 0.75], [0, D, 0.75], [0, D, 0.9], [0, 0, 0.9]])}" fill="#3a2b1d"/>
    <polygon points="${P([[0, 0, H - 0.08], [W, 0, H - 0.08], [W, 0, H], [0, 0, H]])}" fill="url(#brassH)"/>`;
  // floor: carpet with an aisle
  s += `<polygon points="${P([[0, 0, 0], [W, 0, 0], [W, D, 0], [0, D, 0]])}" fill="${c1}"/>`;
  for (let k = 1; k < 13; k++) s += `<polyline points="${P([[k, 0, 0], [k, D, 0]])}" stroke="#fff" stroke-opacity=".025" fill="none"/>`;
  for (let k = 1; k < 9; k++) s += `<polyline points="${P([[0, k, 0], [W, k, 0]])}" stroke="#fff" stroke-opacity=".025" fill="none"/>`;
  s += `<polygon points="${P([[0, 4.4, 0], [W, 4.4, 0], [W, 5.2, 0], [0, 5.2, 0]])}" fill="${c2}"/>`;
  s += `<polygon points="${P([[0, 4.25, 0], [W, 4.25, 0], [W, 4.3, 0], [0, 4.3, 0]])}" fill="#c9a96a" opacity=".35"/><polygon points="${P([[0, 5.0, 0], [W, 5.0, 0], [W, 5.05, 0], [0, 5.05, 0]])}" fill="#c9a96a" opacity=".35"/>`;
  // ceiling light pools
  for (const [a, b] of [[2.6, 2.4], [6.6, 2.4], [10.6, 2.4], [2.6, 6.6], [6.6, 6.6], [10.6, 6.6]]) { const [x, y] = iso(a, b, 0); s += `<ellipse cx="${x}" cy="${y}" rx="120" ry="62" fill="url(#pool)"/>`; }
  // plants in corners
  const plant = (a, b) => { const [x, y] = iso(a, b, 0); return `<g><ellipse cx="${x}" cy="${y}" rx="16" ry="8" fill="#000" opacity=".35"/><path d="M${x - 11} ${y - 2} l3 -22 h16 l3 22z" fill="#3b2e25"/><circle cx="${x}" cy="${y - 38}" r="20" fill="#2f6b45"/><circle cx="${x - 10}" cy="${y - 46}" r="12" fill="#3d8a58"/><circle cx="${x + 10}" cy="${y - 42}" r="11" fill="#357a4e"/></g>`; };
  s += plant(0.6, 0.6) + plant(12.4, 0.6) + plant(0.6, 8.6);
  // desks
  const spots = [[0.9, 1.1], [5.0, 1.1], [9.1, 1.1], [0.9, 5.9], [5.0, 5.9], [9.1, 5.9]];
  desks.forEach((d, k) => {
    const [gx, gy] = spots[k], w = 3.0, dp = 1.25, h = 0.72;
    const [cx, cy] = iso(gx + w / 2, gy + dp / 2, h);
    let g = `<g class="d3" data-desk3="${d.id}" tabindex="0" role="button" aria-label="${d.analyst}, ${d.name} desk. Open it." style="--h:${d.hue}"><g class="d3-lift">`;
    // floor glow + rug
    const [fx, fy] = iso(gx + w / 2, gy + dp + 0.4, 0);
    g += `<ellipse class="d3-glow" cx="${fx}" cy="${fy}" rx="150" ry="62"/>`;
    g += `<polygon points="${P([[gx - 0.3, gy - 0.2, 0], [gx + w + 0.3, gy - 0.2, 0], [gx + w + 0.3, gy + dp + 1.6, 0], [gx - 0.3, gy + dp + 1.6, 0]])}" class="d3-rug"/>`;
    // desk box
    g += `<polygon points="${P([[gx, gy + dp, 0], [gx + w, gy + dp, 0], [gx + w, gy + dp, h], [gx, gy + dp, h]])}" fill="#5a4029"/>`;
    g += `<polygon points="${P([[gx + w, gy, 0], [gx + w, gy + dp, 0], [gx + w, gy + dp, h], [gx + w, gy, h]])}" fill="#3e2c1c"/>`;
    g += `<polygon points="${P([[gx, gy, h], [gx + w, gy, h], [gx + w, gy + dp, h], [gx, gy + dp, h]])}" fill="#7a5a3c"/>`;
    g += `<polygon points="${P([[gx, gy + dp - 0.04, h], [gx + w, gy + dp - 0.04, h], [gx + w, gy + dp, h], [gx, gy + dp, h]])}" fill="#c9a96a" opacity=".6"/>`;
    // keyboard, mug, lamp, papers
    g += `<polygon points="${P([[gx + 1.0, gy + 0.75, h], [gx + 2.0, gy + 0.75, h], [gx + 2.0, gy + 1.0, h], [gx + 1.0, gy + 1.0, h]])}" fill="#1d2229"/>`;
    g += `<polygon points="${P([[gx + 0.2, gy + 0.7, h], [gx + 0.7, gy + 0.62, h], [gx + 0.78, gy + 1.0, h], [gx + 0.28, gy + 1.08, h]])}" fill="#efe9dc"/>`;
    { const [mx, my] = iso(gx + 2.55, gy + 0.85, h); g += `<rect x="${mx - 5}" y="${my - 11}" width="10" height="11" rx="2" fill="#f2efe8"/><path d="M${mx + 5} ${my - 8} q5 2 0 6" stroke="#f2efe8" stroke-width="2" fill="none"/><path class="steam3" d="M${mx - 1} ${my - 14} q-3 -6 1 -12" stroke="#fff" stroke-opacity=".35" fill="none"/>`; }
    // monitors (two screens standing near the back edge, facing you)
    const scr = (a, b) => {
      const z0 = h + 0.14, z1 = h + 0.92, yy = gy + 0.22;
      const [bx, by] = iso((a + b) / 2, yy + 0.05, h);
      let m = `<rect x="${bx - 3}" y="${by - 12}" width="6" height="12" fill="#1a1d22"/>`;
      m += `<polygon points="${P([[a - 0.06, yy, z0 - 0.06], [b + 0.06, yy, z0 - 0.06], [b + 0.06, yy, z1 + 0.06], [a - 0.06, yy, z1 + 0.06]])}" fill="#0a0c10"/>`;
      m += `<polygon class="d3-scr" points="${P([[a, yy, z0], [b, yy, z0], [b, yy, z1], [a, yy, z1]])}"/>`;
      return { m, map: { o: iso(a, yy, z0), u: iso(b, yy, z0), v: iso(a, yy, z1) } };
    };
    const s1 = scr(gx + 0.25, gx + 1.45), s2 = scr(gx + 1.6, gx + 2.75);
    SCREENS[d.id] = s1.map;
    g += s1.m + s2.m;
    g += `<polyline class="spark" data-spark="${d.id}" points=""/>`;
    { const o = s2.map.o, u = s2.map.u, v = s2.map.v; let bars = ''; for (let r = 0; r < 6; r++) { const t = 0.15 + r * 0.13; const x0 = o[0] + (v[0] - o[0]) * (1 - t) + (u[0] - o[0]) * 0.1, y0 = o[1] + (v[1] - o[1]) * (1 - t) + (u[1] - o[1]) * 0.1; bars += `<line class="wl" pathLength="1" data-wl="${d.id}" data-r="${r}" x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${(x0 + (u[0] - o[0]) * 0.5).toFixed(1)}" y2="${(y0 + (u[1] - o[1]) * 0.5).toFixed(1)}"/>`; } g += bars; }
    // analyst from behind on a chair, in front of the desk
    const [px, py] = iso(gx + w / 2, gy + dp + 0.55, 0);
    g += `<ellipse cx="${px}" cy="${py + 2}" rx="34" ry="12" fill="#000" opacity=".35"/>`;
    g += personSVG(d.analyst).replace('<svg class="person ', `<svg x="${(px - 46).toFixed(1)}" y="${(py - 100).toFixed(1)}" width="92" height="100" class="p3 `);
    // status beacon + name tag floating above
    const [tx, ty] = iso(gx + w / 2, gy, h + 1.75);
    g += `<g class="d3-tag" transform="translate(${tx.toFixed(1)} ${ty.toFixed(1)})"><rect x="-92" y="-30" width="184" height="46" rx="6"/><circle class="d3-dot" cx="-76" cy="-14" r="5"/>
      <text x="-64" y="-9" class="d3-name">${d.analyst}</text><text x="-64" y="8" class="d3-desk">${d.name}</text>
      <rect x="-80" y="11" width="160" height="2" fill="#263042"/><rect class="d3-meter" x="-80" y="11" width="2" height="2"/>
      <text x="84" y="-9" text-anchor="end" class="d3-sym"></text><title></title><path d="M-6 16 l6 7 l6 -7z" fill="#0b111b"/></g>`;
    g += `<polygon class="d3-hit" points="${P([[gx - 0.3, gy - 0.2, 0], [gx + w + 0.3, gy - 0.2, 0], [gx + w + 0.3, gy + dp + 1.6, 0], [gx - 0.3, gy + dp + 1.6, 0]])}"/>`;
    g += `</g></g>`;
    s += g;
  });
  const [vx] = iso(W, 0, 0);
  return `<svg class="floor3d-svg" viewBox="0 0 ${Math.ceil(vx + 40)} ${Math.ceil(iso(W, D, 0)[1] + 20)}" role="group" aria-label="3D view of the floor. Click a desk to open it.">
    <defs><linearGradient id="iwin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky.top}"/><stop offset="1" stop-color="${sky.bot}"/></linearGradient>
    <linearGradient id="iwin2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky.top}" stop-opacity=".8"/><stop offset="1" stop-color="${sky.bot}" stop-opacity=".7"/></linearGradient>
    <linearGradient id="brassH" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7a5e2e"/><stop offset=".5" stop-color="#e6cb8c"/><stop offset="1" stop-color="#7a5e2e"/></linearGradient>
    <radialGradient id="pool"><stop offset="0" stop-color="#ffe9bd" stop-opacity=".13"/><stop offset="1" stop-color="#ffe9bd" stop-opacity="0"/></radialGradient>
    <clipPath id="winclip">${winR.join('')}</clipPath></defs>${s}</svg>`;
}
