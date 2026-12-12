/** Drawings for the documentation pictures, made for this project so they can be published with it. */

/** The same "random" numbers every time, so the pictures only change when the app does. */
function numbers(seed: number) {
  let state = seed;
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

const svg = (width: number, height: number, body: string) =>
  `data:image/svg+xml;base64,${Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`,
  ).toString('base64')}`;

const gradient = (id: string, ...stops: string[]) =>
  `<linearGradient id="${id}" x2="0" y2="1">${stops
    .map((c, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${c}"/>`)
    .join('')}</linearGradient>`;

function stars(count: number, width: number, height: number, seed: number) {
  const next = numbers(seed);
  return Array.from(
    { length: count },
    () =>
      `<circle cx="${(next() * width).toFixed(0)}" cy="${(next() * height).toFixed(0)}" r="${(1 + next() * 2.6).toFixed(1)}" fill="#fff" opacity="${(0.35 + next() * 0.6).toFixed(2)}"/>`,
  ).join('');
}

function ridge(width: number, base: number, rise: number, step: number, seed: number, bottom: number) {
  const next = numbers(seed);
  const points = [`0,${bottom}`];
  for (let x = 0; x <= width + step; x += step) points.push(`${x},${(base - next() * rise).toFixed(0)}`);
  return [...points, `${width + step},${bottom}`].join(' ');
}

/** A radio tower on a hill at night. */
function tower() {
  const bars = Array.from({ length: 9 }, (_, i) => {
    const y = 250 + i * 70;
    const half = 12 + i * 9;
    const next = half + 9;
    return `M${1180 - half} ${y}L${1180 + next} ${y + 70}M${1180 + half} ${y}L${1180 - next} ${y + 70}M${1180 - half} ${y}H${1180 + half}`;
  }).join('');
  return svg(
    1800,
    1100,
    `<defs>${gradient('s', '#0c1230', '#27356b', '#e08a5b')}</defs>
    <rect width="1800" height="1100" fill="url(#s)"/>${stars(130, 1800, 560, 7)}
    <circle cx="520" cy="500" r="100" fill="#fff3d0"/><circle cx="562" cy="476" r="88" fill="#222d5e"/>
    <polygon points="${ridge(1800, 760, 170, 150, 3, 1100)}" fill="#2a3263"/>
    <polygon points="${ridge(1800, 890, 110, 190, 11, 1100)}" fill="#171d40"/>
    <path d="M0 1100V985Q600 900 1180 880T1800 960V1100Z" fill="#0a0d1f"/>
    <path d="M1168 240L1090 890M1192 240L1270 890${bars}M1180 130V250" stroke="#0a0d1f" stroke-width="13" fill="none"/>
    <circle cx="1180" cy="130" r="70" fill="#ff4438" opacity=".25"/><circle cx="1180" cy="130" r="18" fill="#ff4438"/>
    <path d="M940 890V790H1070V890Z" fill="#0a0d1f"/><path d="M925 795L1005 745L1085 795Z" fill="#0a0d1f"/>
    <rect x="975" y="815" width="44" height="40" fill="#ffd060"/>`,
  );
}

/** A mug of coffee on a desk. */
function mug() {
  return svg(
    1000,
    1200,
    `<defs>${gradient('s', '#3b4a7c', '#8391bd')}</defs>
    <rect width="1000" height="1200" fill="url(#s)"/>
    <rect y="800" width="1000" height="400" fill="#7a4a2c"/><path d="M0 800H1000V830H0Z" fill="#97613c"/>
    <path d="M690 690h70a90 90 0 0 1 0 190h-70" fill="none" stroke="#c9372c" stroke-width="46"/>
    <path d="M300 600H710V880Q710 960 630 960H380Q300 960 300 880Z" fill="#e2493b"/>
    <path d="M300 600H390V960H380Q300 960 300 880Z" fill="#b9332a"/>
    <ellipse cx="505" cy="600" rx="205" ry="46" fill="#f3d9c4"/><ellipse cx="505" cy="604" rx="178" ry="34" fill="#4a2413"/>
    <path d="M430 530q-50-60 0-120t0-120M520 520q-50-70 0-140t0-130M600 530q-50-60 0-120t0-110" fill="none" stroke="#fff" stroke-width="18" stroke-linecap="round" opacity=".6"/>`,
  );
}

/** An old radio receiver with a lit dial. */
function radio() {
  const ticks = Array.from({ length: 13 }, (_, i) => `M${250 + i * 42} 560v${i % 3 ? 34 : 60}`).join('');
  return svg(
    1000,
    1200,
    `<defs>${gradient('s', '#131a36', '#2e3a69')}<radialGradient id="g"><stop stop-color="#ffe9a0"/><stop offset="1" stop-color="#ffb52e" stop-opacity="0"/></radialGradient></defs>
    <rect width="1000" height="1200" fill="url(#s)"/><rect y="980" width="1000" height="220" fill="#5d3922"/>
    <circle cx="500" cy="620" r="480" fill="url(#g)" opacity=".4"/>
    <rect x="120" y="430" width="760" height="560" rx="40" fill="#54605f"/><rect x="120" y="430" width="760" height="46" rx="23" fill="#7d8b89"/>
    <rect x="215" y="520" width="570" height="150" rx="16" fill="#ffe08a"/><path d="${ticks}" stroke="#4b3208" stroke-width="8"/>
    <path d="M610 525V665" stroke="#d8261c" stroke-width="12"/>
    <circle cx="300" cy="830" r="82" fill="#20282a"/><circle cx="700" cy="830" r="82" fill="#20282a"/>
    <path d="M300 830L345 770M700 830L650 775" stroke="#e9efed" stroke-width="14" stroke-linecap="round"/>
    <path d="M430 780H570M430 820H570M430 860H570" stroke="#20282a" stroke-width="16" stroke-linecap="round"/>`,
  );
}

/** The night operator with headphones. `back` replaces the window behind with one color. */
export function operator(back?: string) {
  const room = back
    ? `<rect width="1000" height="1200" fill="${back}"/>`
    : `<rect width="1000" height="1200" fill="#26315c"/><rect x="90" y="110" width="820" height="640" fill="#0f1634"/>${stars(60, 820, 560, 21).replace(/cx="(\d+)"/g, (_, x) => `cx="${Number(x) + 90}"`)}<path d="M500 110V750M90 430H910" stroke="#3d4a80" stroke-width="22"/>`;
  return svg(
    1000,
    1200,
    `${room}
    <path d="M190 1200Q200 930 420 900H590Q800 930 820 1200Z" fill="#d9532f"/><path d="M420 900Q505 985 590 900L560 820H450Z" fill="#c98d68"/>
    <path d="M330 560Q330 320 505 320T680 560Q680 850 505 880Q330 850 330 560Z" fill="#e6ab83"/>
    <path d="M318 590Q290 280 505 270Q735 270 692 590Q672 470 600 440Q470 470 385 430Q340 490 318 590Z" fill="#2a1a17"/>
    <path d="M400 600Q440 570 475 600M535 600Q575 570 612 600" fill="none" stroke="#2a1a17" stroke-width="14" stroke-linecap="round"/>
    <ellipse cx="438" cy="640" rx="17" ry="22" fill="#2a1a17"/><ellipse cx="574" cy="640" rx="17" ry="22" fill="#2a1a17"/>
    <path d="M505 660L488 722H516" fill="none" stroke="#a8694a" stroke-width="10" stroke-linecap="round"/>
    <ellipse cx="507" cy="785" rx="26" ry="20" fill="#7b2f26"/>
    <path d="M300 600Q290 235 505 232T710 600" fill="none" stroke="#31363f" stroke-width="30"/>
    <rect x="262" y="560" width="78" height="150" rx="34" fill="#31363f"/><rect x="670" y="560" width="78" height="150" rx="34" fill="#31363f"/>`,
  );
}

/** The four panels of the sample comic's second page. */
export const TOWER_PAGE = [
  { name: 'Tower at night', source: tower() },
  { name: 'Coffee', source: mug() },
  { name: 'Receiver', source: radio() },
  { name: 'Operator', source: operator() },
];
