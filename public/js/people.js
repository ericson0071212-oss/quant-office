// Analysts drawn from behind, seated at their desks. Pure SVG so CSS can animate parts.
const SKIN = ['#f1c7a5', '#d9a77f', '#b57e57', '#8a5a3b', '#5e3b26', '#e8b896'];
const HAIR = ['#1b1410', '#3a2316', '#6b4423', '#b07a3e', '#d9c08a', '#2b2b2b', '#7a3b2e', '#c9c9c9'];
export const LOOKS = {
  Rhea: { skin: 1, hair: 6, style: 'pony', shirt: '#c96f3b' },
  Marco: { skin: 0, hair: 0, style: 'short', shirt: '#2f6fa3', headset: true },
  Ines: { skin: 3, hair: 0, style: 'long', shirt: '#7a4fb0' },
  Tomas: { skin: 2, hair: 1, style: 'cap', shirt: '#2f8a6a' },
  Priya: { skin: 3, hair: 0, style: 'bun', shirt: '#b8483c' },
  Kenji: { skin: 5, hair: 5, style: 'short', shirt: '#3d4f9a', headset: true },
  Dana: { skin: 0, hair: 4, style: 'long', shirt: '#b8952e' },
  Omar: { skin: 4, hair: 0, style: 'bald', shirt: '#9a3456' },
  Lena: { skin: 0, hair: 3, style: 'bun', shirt: '#2a8296' },
  Felix: { skin: 1, hair: 2, style: 'short', shirt: '#a99a2a', headset: true },
  Aisha: { skin: 4, hair: 0, style: 'wrap', shirt: '#8e3f8e', wrap: '#2c6b5a' },
  Victor: { skin: 2, hair: 7, style: 'short', shirt: '#2e7a46' },
  Vivian: { skin: 1, hair: 0, style: 'long', shirt: '#1e2a44', jacket: true },
  Theo: { skin: 0, hair: 2, style: 'short', shirt: '#3a5f9e', glasses: true },
  Grace: { skin: 5, hair: 0, style: 'bun', shirt: '#3f8f4f' },
  Sam: { skin: 2, hair: 1, style: 'short', shirt: '#c0642f', headset: true },
  Nadia: { skin: 1, hair: 6, style: 'long', shirt: '#a33a6f' },
  Leo: { skin: 3, hair: 0, style: 'short', shirt: '#5a46a8', glasses: true },
  Iris: { skin: 0, hair: 4, style: 'pony', shirt: '#2a8f86' },
  Dominic: { skin: 2, hair: 0, style: 'bald', shirt: '#2a2a2e', jacket: true, headset: true },
  Harper: { skin: 0, hair: 7, style: 'short', shirt: '#f2f2f2', jacket: true },
  Quinn: { skin: 4, hair: 0, style: 'bun', shirt: '#3c4f7a', glasses: true },
};

function hair(l, h) {
  switch (l.style) {
    case 'bald': return `<path d="M43 52 Q60 72 77 52 L78 62 Q60 80 42 62Z" fill="${h}" opacity=".9"/>`;
    case 'pony': return `<ellipse cx="60" cy="52" rx="18" ry="19" fill="${h}"/><path d="M56 60 Q50 82 58 96 Q66 82 64 60Z" fill="${h}"/><rect x="56" y="58" width="8" height="4" rx="2" fill="#e04f4f"/>`;
    case 'long': return `<ellipse cx="60" cy="52" rx="19" ry="20" fill="${h}"/><path d="M41 52 Q38 86 46 98 L74 98 Q82 86 79 52Z" fill="${h}"/>`;
    case 'bun': return `<ellipse cx="60" cy="53" rx="18" ry="19" fill="${h}"/><circle cx="60" cy="33" r="9" fill="${h}"/>`;
    case 'cap': return `<ellipse cx="60" cy="55" rx="17" ry="17" fill="${h}"/><path d="M42 50 Q60 28 78 50 Z" fill="#20303f"/><rect x="50" y="46" width="20" height="5" rx="2" fill="#20303f"/><circle cx="60" cy="38" r="2" fill="#e04f4f"/>`;
    case 'wrap': return `<path d="M40 56 Q40 30 60 30 Q80 30 80 56 Q82 86 74 96 L46 96 Q38 86 40 56Z" fill="${l.wrap}"/>`;
    default: return `<ellipse cx="60" cy="51" rx="18" ry="18" fill="${h}"/>`;
  }
}
export function personSVG(name, cls = '') {
  const l = LOOKS[name] || LOOKS.Marco, s = SKIN[l.skin], h = HAIR[l.hair];
  return `<svg class="person ${cls}" viewBox="0 0 120 130" aria-hidden="true">
    <g class="torso">
      <g class="arm armL"><path d="M30 104 Q20 90 30 80" stroke="${l.shirt}" stroke-width="11" stroke-linecap="round" fill="none"/><circle cx="31" cy="77" r="5" fill="${s}"/></g>
      <g class="arm armR"><path d="M90 104 Q100 90 90 80" stroke="${l.shirt}" stroke-width="11" stroke-linecap="round" fill="none"/><circle cx="89" cy="77" r="5" fill="${s}"/></g>
      <path d="M20 130 C22 96 38 82 60 82 C82 82 98 96 100 130Z" fill="${l.shirt}"/>
      ${l.jacket ? '<path d="M20 130 C22 96 38 82 60 82 L60 130Z" fill="#141c2e"/><path d="M100 130 C98 96 82 82 60 82 L60 130Z" fill="#141c2e"/>' : ''}
      <path d="M44 84 Q60 92 76 84" stroke="rgba(0,0,0,.25)" stroke-width="3" fill="none"/>
      <g class="head">
        <rect x="53" y="66" width="14" height="16" rx="5" fill="${s}"/>
        <circle cx="41.5" cy="57" r="4" fill="${s}"/><circle cx="78.5" cy="57" r="4" fill="${s}"/>
        <ellipse cx="60" cy="54" rx="17" ry="19" fill="${s}"/>
        ${hair(l, h)}
        ${l.glasses ? '<path d="M41 56 L36 54" stroke="#15181c" stroke-width="2.5"/><path d="M79 56 L84 54" stroke="#15181c" stroke-width="2.5"/>' : ''}
        ${l.headset ? '<path d="M41 56 Q42 30 60 30 Q78 30 79 56" stroke="#15181c" stroke-width="3.5" fill="none"/><rect x="36" y="50" width="7" height="12" rx="3" fill="#15181c"/><rect x="77" y="50" width="7" height="12" rx="3" fill="#15181c"/>' : ''}
      </g>
    </g>
    <rect class="chair" x="30" y="104" width="60" height="30" rx="10" fill="#14171b"/>
    <rect x="34" y="106" width="52" height="4" rx="2" fill="#262b32"/>
  </svg>`;
}

// Seen from above for the overhead floor plan.
export function topPerson(name, x, y, rot = 0) {
  const l = LOOKS[name] || LOOKS.Marco, s = SKIN[l.skin], h = l.style === 'wrap' ? l.wrap : HAIR[l.hair];
  return `<g class="tp" transform="translate(${x} ${y}) rotate(${rot})">
    <ellipse cx="0" cy="6" rx="15" ry="9" fill="${l.jacket ? '#141c2e' : l.shirt}"/>
    <g class="tp-arms"><rect class="ta1" x="-14" y="-12" width="6" height="15" rx="3" fill="${l.shirt}"/><rect class="ta2" x="8" y="-12" width="6" height="15" rx="3" fill="${l.shirt}"/></g>
    <circle cx="0" cy="2" r="8" fill="${l.style === 'bald' ? s : h}"/>${l.style === 'bun' ? `<circle cx="0" cy="9" r="3.5" fill="${h}"/>` : ''}${l.headset ? '<path d="M-8 2 A8 8 0 0 1 8 2" stroke="#15181c" stroke-width="2" fill="none"/>' : ''}
  </g>`;
}
