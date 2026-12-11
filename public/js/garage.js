// Garage art: three original side-profile cars drawn in SVG (no logos or badges).
export const CARS = [
  { id: 'tlx', name: 'Acura TLX', tag: 'Starter car', unlock: 'Where we are now', color: '#7b8794', kind: 'sedan' },
  { id: 'mustang', name: 'Ford Mustang', tag: 'Eval passed', unlock: 'Unlocks when you pass the Lucid eval', color: '#d23b2f', kind: 'fastback' },
  { id: 'm2', name: 'BMW M2 Competition', tag: '$5,000 in payouts', unlock: 'Unlocks at $5,000 in total payouts', color: '#2f7fd8', kind: 'coupe' },
];

const BODY = {
  sedan: 'M30 128 L36 104 Q44 96 70 92 L118 88 Q138 62 170 56 L262 54 Q292 56 318 84 L366 92 Q392 98 396 112 L398 128 Z',
  fastback: 'M26 128 L30 106 Q36 96 64 92 L150 86 Q176 60 210 54 L250 54 Q286 62 330 92 L374 98 Q394 102 396 116 L396 128 Z',
  coupe: 'M44 128 L46 104 Q52 92 82 88 L130 84 Q154 58 190 54 L252 54 Q282 58 310 86 L352 92 Q378 98 382 112 L384 128 Z',
};
const GLASS = {
  sedan: 'M128 88 Q146 66 172 62 L214 61 L214 88 Z M222 61 L262 61 Q284 64 304 86 L222 88 Z',
  fastback: 'M160 86 Q182 64 210 60 L238 60 L238 86 Z M246 60 Q276 66 312 88 L246 87 Z',
  coupe: 'M140 84 Q160 62 190 60 L238 60 L238 84 Z M246 60 Q272 64 296 86 L246 85 Z',
};
const WHEELS = { sedan: [96, 330], fastback: [96, 330], coupe: [110, 318] };

export function carSVG(car, { locked = false, lit = false } = {}) {
  const k = car.kind, [w1, w2] = WHEELS[k], col = locked ? '#2a3140' : car.color;
  const wheel = x => `<g class="wheel"><circle cx="${x}" cy="128" r="25" fill="#0b0d10"/><circle cx="${x}" cy="128" r="16" fill="${locked ? '#3a414c' : '#b8c0ca'}"/>
    ${[0, 72, 144, 216, 288].map(a => `<rect x="${x - 2}" y="113" width="4" height="15" fill="#5b636e" transform="rotate(${a} ${x} 128)"/>`).join('')}<circle cx="${x}" cy="128" r="4" fill="#1a1d22"/></g>`;
  return `<svg class="car-svg ${locked ? 'locked' : ''} ${lit ? 'lit' : ''}" viewBox="0 0 420 170" aria-hidden="true">
    <defs><linearGradient id="paint-${car.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity="1"/><stop offset=".55" stop-color="${col}"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></linearGradient>
    <radialGradient id="hl-${car.id}"><stop offset="0" stop-color="#fff7d6" stop-opacity=".9"/><stop offset="1" stop-color="#fff7d6" stop-opacity="0"/></radialGradient></defs>
    <ellipse cx="212" cy="154" rx="190" ry="10" fill="#000" opacity=".45"/>
    ${lit && !locked ? `<path d="M394 106 L520 80 L520 150 Z" fill="url(#hl-${car.id})" class="beam"/>` : ''}
    <path d="${BODY[k]}" fill="url(#paint-${car.id})" stroke="#000" stroke-opacity=".35"/>
    <path d="${GLASS[k]}" fill="${locked ? '#1a2029' : '#9fc6e6'}" opacity="${locked ? 1 : 0.75}"/>
    <path d="M40 112 L392 112" stroke="#fff" stroke-opacity=".12" stroke-width="2"/>
    ${k === 'fastback' ? '<path d="M300 92 L360 98" stroke="#111" stroke-width="3" opacity=".5"/><rect x="200" y="70" width="6" height="30" fill="#fff" opacity=".18"/>' : ''}
    ${k === 'coupe' ? '<path d="M70 104 Q110 96 150 100" stroke="#111" stroke-width="2" opacity=".4"/><circle cx="364" cy="104" r="3" fill="#111"/>' : ''}
    <rect x="${k === 'coupe' ? 370 : 382}" y="100" width="14" height="7" rx="3" fill="${locked ? '#3a414c' : '#fff3c4'}" class="headlight"/>
    <rect x="${k === 'coupe' ? 46 : 32}" y="102" width="10" height="7" rx="2" fill="${locked ? '#3a414c' : '#ff3b3b'}"/>
    ${wheel(w1)}${wheel(w2)}
    ${locked ? '<g transform="translate(212 86)"><rect x="-16" y="-4" width="32" height="26" rx="5" fill="#9aa6b8"/><path d="M-10 -4 V-12 A10 10 0 0 1 10 -12 V-4" stroke="#9aa6b8" stroke-width="5" fill="none"/><circle cx="0" cy="8" r="4" fill="#2a3140"/></g>' : ''}
  </svg>`;
}
