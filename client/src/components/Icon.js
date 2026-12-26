import React from 'react';

// The app's own icon set: small shaded drawings of things from a law office (brass, paper, stone).
// Icons are still named by their emoji, so <Icon e="📁" /> draws the folder. An emoji without a
// drawing here is shown as it is.

const GRADIENTS = {
  blue: ['#7FB0EC', '#3D6FB0', '#274B80'], navy: ['#5B7599', '#2B405F', '#16233A'], teal: ['#74CFC4', '#2E8E86', '#1B625C'],
  brass: ['#FCE7A6', '#DDA83A', '#9A6A17'], 'brass-deep': ['#D9A63E', '#A8751C', '#7C530F'], paper: ['#FFFFFF', '#F6F8FB', '#D5DDE8'],
  stone: ['#FFFFFF', '#DDE3EA', '#9EABBB'], steel: ['#F7F9FC', '#A9B5C5', '#66758B'], wood: ['#D79A62', '#9A5B2B', '#653614'],
  red: ['#F58F80', '#CE4A3E', '#8E2620'], green: ['#8BDCA8', '#2F9A5F', '#1A683D'], glass: ['#EAF7FF', '#A9D8F4', '#5FA3D3'],
  skin: ['#F7D2B0', '#DDA57A', '#B97C52'], hair: ['#5A4536', '#33251C', '#1D140E'],
};

// Rendered once, at the top of the app; every icon refers to these
export function IconDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        {Object.entries(GRADIENTS).map(([name, [light, mid, dark]]) => (
          <linearGradient key={name} id={`ic-${name}`} x1="0.15" y1="0" x2="0.7" y2="1">
            <stop offset="0" stopColor={light} /><stop offset="0.5" stopColor={mid} /><stop offset="1" stopColor={dark} />
          </linearGradient>
        ))}
      </defs>
    </svg>
  );
}

const g = (name) => `url(#ic-${name})`;
const line = (d, stroke, width, extra) => <path d={d} fill="none" stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" {...extra} />;
const shine = (d, opacity = 0.4) => <path d={d} fill="#fff" opacity={opacity} />;

const page = (
  <>
    <path d="M9 6a3 3 0 0 1 3-3h16l11 11v28a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3z" fill={g('paper')} stroke="#B9C5D4" strokeWidth=".8" />
    <path d="M28 3v8a3 3 0 0 0 3 3h8z" fill="#C3CEDC" />
  </>
);
const file = (tone) => (
  <>{page}{line('M15 13h8M15 19h18', '#A9B6C7', 2)}<rect x="5" y="25" width="30" height="13" rx="3" fill={g(tone)} />{line('M11 31.5h18', '#fff', 2.6)}</>
);
const bust = (suit, tie) => (
  <>
    <path d="M6 45c0-10.500 7-16.500 18-16.500S42 34.500 42 45z" fill={g(suit)} />
    <path d="M17.500 29.300 24 39l6.500-9.700c-3.500-1-9.500-1-13 0z" fill="#fff" />
    <path d="M22.400 32.500h3.200l1.600 8.500-3.200 3.500-3.200-3.500z" fill={g(tie)} />
    <path d="M20 24h8v5.500a4 4 0 0 1-8 0z" fill="#C98F64" />
    <ellipse cx="24" cy="16.500" rx="8.800" ry="10" fill={g('skin')} />
    <path d="M14.600 17C13 8 17.500 3.500 24 3.500S35 8 33.400 17c-.8-3.500-2-5.500-3.900-6.500-3.700 1.600-8.300 1.400-11-.2-2 1.200-3.200 3.200-3.900 6.700z" fill={g('hair')} />
  </>
);
const coin = (y) => (
  <><path d={`M4 ${y}v5c0 2.500 5 4.500 11 4.500S26 ${y + 7.5} 26 ${y + 5}v-5z`} fill={g('brass-deep')} /><ellipse cx="15" cy={y} rx="11" ry="4.500" fill={g('brass')} /></>
);
const calendar = (
  <>
    <rect x="5" y="8" width="38" height="36" rx="6" fill={g('paper')} stroke="#B9C5D4" strokeWidth=".8" />
    <path d="M5 14a6 6 0 0 1 6-6h26a6 6 0 0 1 6 6v6H5z" fill={g('red')} />
    {shine('M7 14a4 4 0 0 1 4-4h26a4 4 0 0 1 4 4v1C30 13 18 13 7 16z', 0.25)}
    <rect x="13" y="4" width="4" height="10" rx="2" fill={g('steel')} /><rect x="31" y="4" width="4" height="10" rx="2" fill={g('steel')} />
    {[[12, 25], [20, 25], [28, 25], [12, 33], [28, 33]].map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="5" height="5" rx="1.200" fill="#B4C0D0" />)}
    <rect x="19" y="32" width="7" height="7" rx="1.800" fill={g('blue')} />
  </>
);
const pencil = (
  <g transform="rotate(42 34 26)">
    <rect x="31" y="8" width="7" height="25" fill={g('brass')} /><rect x="31" y="5" width="7" height="4" rx="1.500" fill={g('red')} />
    <path d="M31 33h7l-3.500 8z" fill="#F0CFA4" /><path d="m33.300 38.300 1.200 2.700 1.200-2.700z" fill="#26344B" />
  </g>
);
const people = (
  <>
    <g transform="translate(19 3) scale(.6)">{bust('teal', 'brass')}</g>
    <g transform="translate(-1 10) scale(.75)">{bust('navy', 'red')}</g>
  </>
);
const lock = (
  <>
    <path d="M14 23v-7a10 10 0 0 1 20 0v7" fill="none" stroke={g('steel')} strokeWidth="5" />
    <rect x="8" y="21" width="32" height="24" rx="5" fill={g('brass')} />
    {shine('M10 26a3 3 0 0 1 3-3h22a3 3 0 0 1 3 3v2C28 25 19 26 10 30z', 0.4)}
    <circle cx="24" cy="31.500" r="3.200" fill="#553A0C" /><path d="M22.600 32h2.800l1 7h-4.800z" fill="#553A0C" />
  </>
);
const scales = (
  <>
    <path d="M22.300 9h3.400l1 30h-5.400z" fill={g('brass')} /><path d="M13 44c0-4 4-6.500 11-6.500S35 40 35 44z" fill={g('brass')} />
    <circle cx="24" cy="7" r="3.600" fill={g('brass')} />
    {line('M8 14.500c7 0 10-3 16-3s9 3 16 3', '#C08B27', 3.200)}
    {line('M8.500 15 3.500 28M8.500 15l5.500 13M39.500 15 34 28M39.500 15l5 13', '#A8751C', 1.200)}
    <path d="M1.500 27.500h14.500c0 4.500-3 7-7.200 7s-7.300-2.500-7.300-7z" fill={g('brass')} /><path d="M32 27.500h14.500c0 4.500-3 7-7.300 7s-7.200-2.500-7.200-7z" fill={g('brass')} />
    {shine('M3 28.500h7c-1 2.500-2 4-3 4.500-2.300-.6-3.700-2.200-4-4.500zM33.500 28.500h7c-1 2.500-2 4-3 4.500-2.300-.6-3.700-2.200-4-4.500z', 0.45)}
  </>
);
const mail = (
  <>
    <rect x="3" y="10" width="42" height="30" rx="4" fill={g('paper')} stroke="#B9C5D4" strokeWidth=".8" />
    {line('m5 38 14-13M43 38 29 25', '#C3CEDC', 1.500)}
    <path d="M4 12.500C5 11 6 10 7.500 10h33c1.500 0 2.500 1 3.500 2.500L26.500 27a4 4 0 0 1-5 0z" fill="#E6ECF3" stroke="#B9C5D4" strokeWidth=".8" />
    <circle cx="24" cy="26.500" r="5" fill={g('red')} />
  </>
);
const dot = (tone) => <><circle cx="24" cy="24" r="15" fill={g(tone)} /><ellipse cx="20" cy="17" rx="7" ry="4" fill="#fff" opacity=".45" /></>;

const ART = {
  '🏠': (
    <>
      <path d="M32 8h5.500v11H32z" fill={g('red')} /><path d="M9 21h30v21a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2z" fill={g('paper')} stroke="#B9C5D4" strokeWidth=".8" />
      <path d="M22.700 4.800a2 2 0 0 1 2.600 0L44 21.500c1.300 1.200.5 3.300-1.300 3.300H5.300C3.500 24.800 2.700 22.700 4 21.500z" fill={g('blue')} />
      {shine('M22.700 6.500 6 21.500c4-1 12-7 18-14z', 0.45)}
      <path d="M20 44V33.500a4 4 0 0 1 8 0V44z" fill={g('wood')} /><circle cx="26" cy="38.500" r="1" fill="#FCE7A6" />
      <rect x="12" y="29" width="5.500" height="6.500" rx="1" fill={g('glass')} stroke="#8FA6BD" strokeWidth=".7" /><rect x="30.500" y="29" width="5.500" height="6.500" rx="1" fill={g('glass')} stroke="#8FA6BD" strokeWidth=".7" />
    </>
  ),
  '📁': (
    <>
      <path d="M4 11a3 3 0 0 1 3-3h11l4.500 4.500H41a3 3 0 0 1 3 3V38H4z" fill={g('brass-deep')} />
      <rect x="8" y="14" width="32" height="20" rx="2" fill={g('paper')} />{line('M13 18h16', '#B4C0D0', 1.600)}
      <path d="M2.600 24.300A3 3 0 0 1 5.600 21h36.800a3 3 0 0 1 3 3.300l-1.700 14.900a3 3 0 0 1-3 2.700H7.300a3 3 0 0 1-3-2.700z" fill={g('brass')} />
      {shine('M4.200 24.200a1.500 1.500 0 0 1 1.500-1.700h36.600a1.500 1.500 0 0 1 1.500 1.700l-.2 1.800C30 25 16 26 4.700 30z', 0.4)}
    </>
  ),
  '💬': (
    <>
      <path d="M20 17h20a5 5 0 0 1 5 5v10a5 5 0 0 1-4 4.900V44l-8-7H20a5 5 0 0 1-5-5V22a5 5 0 0 1 5-5z" fill={g('teal')} />
      <path d="M8 4h22a5 5 0 0 1 5 5v14a5 5 0 0 1-5 5H18l-9 7.500V28H8a5 5 0 0 1-5-5V9a5 5 0 0 1 5-5z" fill={g('blue')} />
      {shine('M8 5.500h22A3.500 3.500 0 0 1 33.500 9v3C24 10 14 11 4.500 15V9A3.500 3.500 0 0 1 8 5.500z', 0.35)}
      {[11.500, 19, 26.500].map(x => <circle key={x} cx={x} cy="17" r="2.300" fill="#fff" />)}
    </>
  ),
  '📄': (
    <>
      {page}{line('M15 13h8M15 20h18M15 26h18M15 32h9', '#94A4B8', 2)}
      <path d="m28.500 38-1.500 8 4.500-2.500L36 46l-1.500-8z" fill="#A3322A" /><circle cx="31.500" cy="35.500" r="5.500" fill={g('red')} /><circle cx="31.500" cy="35.500" r="3.200" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="1" />
    </>
  ),
  '📕': file('red'),
  '📘': file('blue'),
  '🖼': (
    <>
      <rect x="3" y="7" width="42" height="34" rx="4" fill={g('wood')} /><rect x="7" y="11" width="34" height="26" rx="1.500" fill={g('glass')} />
      <circle cx="33" cy="17.500" r="3.500" fill={g('brass')} /><path d="m7 33 10-12 8 9 5-5 11 10v.5a1.500 1.500 0 0 1-1.500 1.500h-31A1.500 1.500 0 0 1 7 35.500z" fill={g('green')} />
    </>
  ),
  '👤': bust('navy', 'teal'),
  '👥': people,
  '👨‍👩‍👧': people,
  '👔': (
    <>
      <rect x="4" y="15" width="40" height="28" rx="5" fill={g('wood')} />
      <path d="M17 15v-3a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v3" fill="none" stroke="#5B3012" strokeWidth="3.200" />
      {shine('M6 20a3 3 0 0 1 3-3h30a3 3 0 0 1 3 3v3C30 20 18 21 6 26z', 0.25)}
      {line('M4.500 27c11 5 28 5 39 0', '#5B3012', 1.600)}<rect x="20.500" y="26.500" width="7" height="7" rx="1.500" fill={g('brass')} />
    </>
  ),
  '📅': calendar,
  '🗓': calendar,
  '⚖': scales,
  '🏛': (
    <>
      <path d="M23 4.500a2 2 0 0 1 2 0l18 10.300c1.600 1 1 3.200-.9 3.200H5.900c-1.900 0-2.500-2.200-.9-3.200z" fill={g('stone')} stroke="#8B99AB" strokeWidth=".8" />
      <circle cx="24" cy="12.500" r="2.600" fill={g('brass')} /><rect x="6" y="18" width="36" height="3.500" fill="#B9C5D4" />
      {[8.500, 17, 25.500, 34].map(x => <rect key={x} x={x} y="21.500" width="5.500" height="15.500" fill={g('stone')} stroke="#8B99AB" strokeWidth=".6" />)}
      <rect x="5.500" y="37" width="37" height="3.500" rx=".8" fill={g('stone')} stroke="#8B99AB" strokeWidth=".6" /><rect x="2.500" y="40.500" width="43" height="4" rx="1" fill={g('stone')} stroke="#8B99AB" strokeWidth=".6" />
    </>
  ),
  '💰': (
    <>
      {coin(35)}{coin(28.500)}{coin(22)}
      <circle cx="32" cy="22" r="14" fill={g('brass-deep')} /><circle cx="31.300" cy="21.300" r="13.300" fill={g('brass')} /><circle cx="31.300" cy="21.300" r="10.300" fill="none" stroke="#9A6A17" strokeOpacity=".55" strokeWidth="1.200" />
      {line('M27 15.500h9M27 19.500h9M29 15.500c7 0 7 8 0 8h-1.500l6.500 5.500', '#7C530F', 2)}
    </>
  ),
  '🔍': (
    <>
      {line('m30 30 13 13', '#653614', 7.500)}{line('m30.500 29.500 12 12', '#C08048', 2.500)}
      <circle cx="19.500" cy="19.500" r="15.500" fill={g('steel')} /><circle cx="19.500" cy="19.500" r="11.800" fill={g('glass')} />
      {shine('M10.500 18a9.500 9.500 0 0 1 9-7.500c-4 2-6.500 5-7 9z', 0.85)}
    </>
  ),
  '🔔': (
    <>
      <circle cx="24" cy="6" r="3.200" fill={g('brass-deep')} /><path d="M19 40h10a5 5 0 0 1-10 0z" fill={g('brass-deep')} />
      <path d="M24 6c8 0 12.500 6 12.500 14 0 8 2 11 5 14 1.500 1.600.6 4-1.500 4H8c-2.100 0-3-2.400-1.500-4 3-3 5-6 5-14C11.500 12 16 6 24 6z" fill={g('brass')} />
      {shine('M22 8.500c-5.500 1-8 5.500-8 11.500 0 6-.8 9.500-2.500 12.500 5-3 6.500-8 6.500-13.500 0-4.500 1-8 4-10.500z', 0.6)}
    </>
  ),
  '📹': (
    <>
      <path d="m32 21 11-6.500c1.300-.8 3 .1 3 1.700v16.600c0 1.600-1.700 2.500-3 1.700L32 28z" fill={g('steel')} /><rect x="2" y="11" width="32" height="27" rx="6" fill={g('navy')} />
      {shine('M4 17a4 4 0 0 1 4-4h20a4 4 0 0 1 4 4v1C22 16 13 17 4 21z', 0.25)}
      <circle cx="16.500" cy="25.500" r="8.200" fill={g('steel')} /><circle cx="16.500" cy="25.500" r="6" fill="#0F1A2C" /><circle cx="16.500" cy="25.500" r="4" fill={g('blue')} /><circle cx="15" cy="23.800" r="1.300" fill="#fff" />
      <circle cx="28.500" cy="16" r="1.900" fill="#F0584A" />
    </>
  ),
  '📞': (
    <>
      <rect x="11" y="2" width="26" height="44" rx="6" fill={g('navy')} /><rect x="13.500" y="7" width="21" height="33" rx="2" fill={g('glass')} />
      {shine('M13.500 9a2 2 0 0 1 2-2H28L13.500 28z', 0.45)}<rect x="20.500" y="4" width="7" height="1.500" rx=".75" fill="#8EA0B8" />
      <circle cx="24" cy="31" r="5.500" fill={g('green')} />{line('m21.500 31 1.800 1.900 3.300-3.700', '#fff', 1.700)}<rect x="20" y="42" width="8" height="1.600" rx=".8" fill="#8EA0B8" />
    </>
  ),
  '🏢': (
    <>
      <path d="M27 16h15a2 2 0 0 1 2 2v26H27z" fill={g('stone')} stroke="#8B99AB" strokeWidth=".7" /><rect x="6" y="4" width="24" height="40" rx="2" fill={g('blue')} />
      {[9, 16, 23, 30].map(y => [10, 16, 22].map(x => <rect key={`${x}-${y}`} x={x} y={y} width="4" height="4.500" rx=".6" fill={(x + y) % 4 ? '#DDF0FC' : '#FCE7A6'} />))}
      {[22, 28, 34].map(y => <rect key={y} x="33.500" y={y} width="7" height="3" rx=".6" fill="#8FB4D6" />)}
      <rect x="14.500" y="37" width="7" height="7" fill="#16233A" /><rect x="3" y="43.500" width="42" height="2" rx="1" fill="#8B99AB" />
    </>
  ),
  '✅': <><circle cx="24" cy="24" r="20" fill={g('green')} />{shine('M8 21C9 12 16 6 24 6s14 5 16 11C30 14 18 15 8 21z', 0.3)}{line('m15 24.500 6.500 6.500L34 18', '#fff', 5)}</>,
  '⚠': (
    <>
      <path d="M20.500 6a4 4 0 0 1 7 0l17 31a4 4 0 0 1-3.500 6H7a4 4 0 0 1-3.500-6z" fill={g('brass')} />{shine('M22 8a2.300 2.300 0 0 1 4 0l3 5.500C20 18 13 25 6 36z', 0.4)}
      {line('M24 17v11', '#3A2A08', 4.500)}<circle cx="24" cy="35.500" r="2.700" fill="#3A2A08" />
    </>
  ),
  '🔒': lock,
  '🔐': lock,
  '⏳': (
    <>
      <path d="M12 7h24c0 9-4 12-9 17 5 5 9 8 9 17H12c0-9 4-12 9-17-5-5-9-8-9-17z" fill={g('glass')} stroke="#7FA8C6" strokeWidth=".8" />
      <path d="M15.500 14h17c-1.500 3.500-5 6-8.500 9.500-3.500-3.500-7-6-8.500-9.500zM14.500 41c.5-5 5-7 9.500-9 4.500 2 9 4 9.500 9z" fill={g('brass')} />{line('M24 23v10', '#DDA83A', 1.400)}
      <rect x="8" y="3" width="32" height="5.500" rx="2.500" fill={g('wood')} /><rect x="8" y="39.500" width="32" height="5.500" rx="2.500" fill={g('wood')} />
    </>
  ),
  '⚡': <><path d="M28 2 8 27h12l-3 19 22-27H26z" fill={g('brass')} stroke="#9A6A17" strokeWidth=".8" strokeLinejoin="round" />{shine('M25.500 7 12 25h9z', 0.5)}</>,
  '📋': (
    <>
      <rect x="6" y="6" width="36" height="40" rx="5" fill={g('wood')} /><rect x="10" y="11" width="28" height="31" rx="2" fill={g('paper')} />{line('M22 21h11M22 28h11M22 35h7', '#94A4B8', 2)}
      {line('m14 21 1.500 1.500 3-3M14 28l1.500 1.500 3-3', '#2F9A5F', 1.900)}<rect x="13.500" y="33.500" width="4" height="4" rx=".8" fill="none" stroke="#94A4B8" strokeWidth="1.300" />
      <path d="M16 8.500a2.500 2.500 0 0 1 2.500-2.500H20a4 4 0 0 1 8 0h1.500A2.500 2.500 0 0 1 32 8.500V13H16z" fill={g('steel')} />
    </>
  ),
  '📊': (
    <>
      <rect x="3" y="4" width="42" height="40" rx="6" fill={g('paper')} stroke="#B9C5D4" strokeWidth=".8" />
      <rect x="10" y="25" width="7" height="13" rx="1.500" fill={g('teal')} /><rect x="20.500" y="17" width="7" height="21" rx="1.500" fill={g('blue')} /><rect x="31" y="10" width="7" height="28" rx="1.500" fill={g('brass')} />{line('M8 40h32', '#94A4B8', 1.500)}
    </>
  ),
  '✏': <g transform="translate(24 24) scale(1.3) translate(-31 -23.500)">{pencil}</g>,
  '📝': <>{page}{line('M15 13h8M15 20h13M15 27h9M15 34h7', '#94A4B8', 2)}{pencil}</>,
  '💳': (
    <>
      <rect x="2" y="9" width="44" height="30" rx="5" fill={g('blue')} /><rect x="2" y="14.500" width="44" height="6" fill="#16233A" />
      <rect x="7" y="25" width="9" height="7" rx="1.500" fill={g('brass')} />{line('M7 28.500h9M11.500 25v7', '#9A6A17', 0.800)}{line('M22 33h8M33 33h7', '#DDEBFA', 2)}
    </>
  ),
  '✉': mail,
  '📧': mail,
  '📨': mail,
  '🕐': (
    <>
      <circle cx="24" cy="24" r="21" fill={g('steel')} /><circle cx="24" cy="24" r="17" fill={g('paper')} />{line('M24 9.500v2.500M24 36v2.500M9.500 24H12M36 24h2.500', '#7488A3', 2)}
      {line('M24 24V14M24 24l7 4.500', '#1C2A40', 2.800)}<circle cx="24" cy="24" r="2" fill="#CE4A3E" />
    </>
  ),
  '📚': (
    <>
      <rect x="5" y="7" width="10" height="37" rx="1.500" fill={g('red')} /><rect x="15.500" y="11" width="10" height="33" rx="1.500" fill={g('teal')} /><rect x="29" y="8" width="10" height="36" rx="1.500" fill={g('blue')} transform="rotate(-9 34 44)" />
      {line('M7 14h6M7 37h6M17.500 18h6M17.500 37h6', '#FCE7A6', 1.800)}<g transform="rotate(-9 34 44)">{line('M31 15h6M31 37h6', '#FCE7A6', 1.800)}</g>
    </>
  ),
  '🛡': <><path d="M24 3c5 4 11 5.500 17 5.500 1 17-4 29-17 36.500C11 37.500 6 25.500 7 8.500 13 8.500 19 7 24 3z" fill={g('steel')} /><path d="M24 8c4 3 8.500 4 13 4.200.4 13-3.500 22-13 27.800-9.500-5.800-13.400-14.800-13-27.800C15.500 12 20 11 24 8z" fill={g('blue')} />{line('m17 24 5.500 5.500L32 19', '#fff', 4)}</>,
  '📍': <><ellipse cx="24" cy="43.500" rx="9" ry="2.500" fill="#1C2A40" opacity=".18" /><path d="M24 2c9 0 15 6.500 15 15 0 10-10 17-15 27C19 34 9 27 9 17 9 8.500 15 2 24 2z" fill={g('red')} />{shine('M22 5c-6 .8-10 5.500-10 12 0 2 .5 4 1.500 6C14 14 17 8.500 22 5z', 0.4)}<circle cx="24" cy="17" r="6" fill="#fff" /></>,
  '🚨': (
    <>
      {line('M24 3v5M7 11l4 3.500M41 11l-4 3.500M3 24h4.500M40.500 24H45', '#F5A25D', 3)}
      <path d="M12 36V25a12 12 0 0 1 24 0v11z" fill={g('red')} />{shine('M15 33v-8a9 9 0 0 1 8-9c-3.500 3-4.500 7-4.500 17z', 0.5)}<circle cx="25" cy="26" r="3.500" fill="#FFE3B8" />
      <path d="M8 38a3 3 0 0 1 3-3h26a3 3 0 0 1 3 3v6H8z" fill={g('steel')} />
    </>
  ),
  '🗣': (
    <>
      <circle cx="24" cy="24" r="20.500" fill={g('blue')} /><path d="M13 8c5-2 9-1 11 2s-1 5-4 7-2 6-6 7-8-1-10-3c1-6 4-10.500 9-13zM30 21c5-2 10-1 14 2 0 8-4 14-9 17-3-2-2-6-4-9s-4-8-1-10z" fill={g('green')} />
      {shine('M7 20C8 11 15 5.500 24 5.500S38 10 41 17C30 13 18 13 7 20z', 0.3)}
    </>
  ),
  '🤖': (
    <>
      {line('M24 11V5', '#8EA0B8', 2.500)}<circle cx="24" cy="5" r="3" fill={g('red')} /><rect x="3" y="20" width="6" height="12" rx="3" fill={g('blue')} /><rect x="39" y="20" width="6" height="12" rx="3" fill={g('blue')} />
      <rect x="7" y="10" width="34" height="32" rx="9" fill={g('steel')} /><rect x="11" y="16" width="26" height="14" rx="6" fill={g('navy')} />
      <circle cx="18" cy="23" r="3.200" fill="#74E0FF" /><circle cx="30" cy="23" r="3.200" fill="#74E0FF" />{line('M18 36h12', '#274B80', 2.500)}
    </>
  ),
  '🎯': (
    <>
      <circle cx="22" cy="26" r="19" fill={g('red')} /><circle cx="22" cy="26" r="14" fill={g('paper')} /><circle cx="22" cy="26" r="9.500" fill={g('red')} /><circle cx="22" cy="26" r="4.500" fill={g('paper')} />
      {line('M22 26 39 9', '#5B3012', 3)}<path d="m36 12 .5-7L43 2l.5 3.500L47 6l-3.500 6z" fill={g('blue')} />
    </>
  ),
  '💡': (
    <>
      <path d="M24 3a15 15 0 0 1 9 27c-1.500 1.200-2 2.500-2 4H17c0-1.500-.5-2.800-2-4A15 15 0 0 1 24 3z" fill={g('brass')} />{shine('M21 6c-6 1.500-9 7-7.500 13.500C15 14 17 10 21 6z', 0.75)}
      {line('m19.500 19 2.500 4 2-3 2 3 2.500-4M22 23v10M26 23v10', '#9A6A17', 1.500)}<rect x="17" y="34" width="14" height="7" rx="2" fill={g('steel')} />{line('M17.500 37.500h13', '#66758B', 1.200)}<path d="M20 41h8a4 4 0 0 1-8 0z" fill="#3B4A5F" />
    </>
  ),
  '🚩': <><rect x="8" y="4" width="4" height="41" rx="2" fill={g('wood')} /><circle cx="10" cy="4.500" r="3" fill={g('brass')} /><path d="M12 8c10-5 16 5 30 0l-5 10 5 10c-14 5-20-5-30 0z" fill={g('red')} />{shine('M12 9.500c9-4 15 4 26 1.500l-1.500 3C27 16 20 9 12 14z', 0.3)}</>,
  '💾': (
    <>
      <path d="M5 9a4 4 0 0 1 4-4h26l8 8v26a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" fill={g('blue')} /><rect x="13" y="5" width="20" height="13" rx="1.500" fill={g('steel')} /><rect x="26" y="7.500" width="4" height="8" rx="1" fill="#274B80" />
      <rect x="11" y="24" width="26" height="19" rx="2" fill={g('paper')} />{line('M16 30h16M16 36h11', '#94A4B8', 2)}
    </>
  ),
  '📜': (
    <>
      <path d="M11 8h27v28a7 7 0 0 1-7 7H11z" fill="#F3DFB5" /><path d="M11 8h27v28a7 7 0 0 1-7 7H11z" fill={g('brass')} opacity=".28" />
      <rect x="6" y="4" width="36" height="7.500" rx="3.700" fill={g('wood')} /><rect x="4" y="37.500" width="33" height="7.500" rx="3.700" fill={g('wood')} />{line('M17 17h15M17 23h15M17 29h9', '#8A6A35', 2)}<circle cx="32" cy="31" r="4" fill={g('red')} />
    </>
  ),
  '🔄': <><circle cx="24" cy="24" r="21" fill={g('teal')} />{shine('M6 21C7 11 15 5 24 5s15 5 17 13C30 13 17 14 6 21z', 0.3)}{line('M13.500 22a11 11 0 0 1 19.500-4.500M34.500 26A11 11 0 0 1 15 30.500', '#fff', 3.600)}{line('M34 10.500v7.500h-7.500M14 37.500V30h7.500', '#fff', 3.600)}</>,
  '🔑': <><path d="M22 21h23v5l-3 3-3-3-3 3-3-3-3 3h-8z" fill={g('brass')} /><circle cx="14" cy="24" r="12" fill={g('brass')} />{shine('M4 22c1-6 5-9 10-9 4 0 7 2 8.500 5C16 16 10 17 4 22z', 0.45)}<circle cx="10.500" cy="24" r="3.700" fill="#fff" stroke="#9A6A17" strokeWidth="1.200" />{line('M23 24h19', '#9A6A17', 1.200)}</>,
  '📤': (
    <>
      <path d="M4 28h11l3 5h12l3-5h11v12a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill={g('steel')} /><path d="M9 19h30l5 9H33l-3 5H18l-3-5H4z" fill={g('stone')} />
      <path d="M24 2 35 14h-6.500v14h-9V14H13z" fill={g('blue')} />
    </>
  ),
  '☁': (
    <>
      <path d="M13 38a10 10 0 0 1-1.500-19.900A13 13 0 0 1 36.500 17 10.600 10.600 0 0 1 36 38z" fill={g('blue')} />{shine('M13 19.500c2-6.500 7-10 12-10 4.500 0 8 2.500 9.500 6C27 14 20 15 13 19.500z', 0.45)}
      {line('M24 43V25M17 31l7-7 7 7', '#fff', 4)}
    </>
  ),
  '🎉': (
    <>
      <path d="M4 44 15 17l16 16z" fill={g('brass')} />{line('m11.500 27 9.500 10M8 36l5 4.500', '#CE4A3E', 2.800)}<ellipse cx="23" cy="25" rx="11.200" ry="4" transform="rotate(45 23 25)" fill={g('brass-deep')} />
      {line('M24 20c0-6 5-6 3-13M29 24c5-1 6-6 13-4', '#3D6FB0', 2.600)}<circle cx="36" cy="10" r="2.600" fill="#CE4A3E" /><circle cx="17" cy="9" r="2.200" fill="#2E8E86" /><circle cx="41" cy="31" r="2.400" fill="#2F9A5F" /><rect x="38" y="2" width="4.500" height="4.500" rx="1" fill="#DDA83A" />
    </>
  ),
  '✈': <><path d="M44 4c2 2 0 6-3 9l-7 7 5 21-4 3-9-17-8 8 1 7-3 3-4-8-8-4 3-3 7 1 8-8L5 14l3-4 21 5 7-7c3-3 6-5 8-4z" fill={g('blue')} />{shine('M43 6c-3 0-5 2-8 5L13 33l2 1 21-21c3-3 6-5 7-7z', 0.5)}</>,
  '🤝': (
    <>
      <path d="M1 13h9v20H1z" fill={g('navy')} /><path d="M38 13h9v20h-9z" fill={g('teal')} /><rect x="9" y="14" width="4" height="18" fill="#fff" /><rect x="35" y="14" width="4" height="18" fill="#fff" />
      <path d="M13 16h9l13 1v13l-3 2-9 7c-2 1.500-4 1-5.500-.5L13 31z" fill={g('skin')} /><path d="M20 17c3-2.500 7-2.500 10-1h5v12l-3 1-8-7c-2 3-5 4-7 2-1-1 1-4.500 3-7z" fill="#E9B58B" stroke="#B97C52" strokeWidth=".9" />{line('m20 38-3-3M24 37.500l-4-4M28 35l-4.500-4.500', '#A8693F', 1.300)}
    </>
  ),
  '🎓': (
    <>
      <path d="M11 22v11c0 4 6 7 13 7s13-3 13-7V22z" fill={g('navy')} /><path d="M24 7 1.500 18.500 24 30l22.500-11.500z" fill={g('navy')} />{shine('M24 9 6 18.300l5 2.500C17 16 25 12.500 33 13.500z', 0.25)}
      {line('M24 18.500 41 22v11', '#DDA83A', 2)}<path d="M38.500 32h5l1 9h-7z" fill={g('brass')} />
    </>
  ),
  '🙏': (
    <>
      <path d="M5 35 15 26l7 8-9 11-8-3z" fill={g('navy')} /><path d="M43 35 33 26l-7 8 9 11 8-3z" fill={g('navy')} />
      <path d="M23.500 4c-3 0-3.500 4-4 9L14 27l7 9 2.500-3z" fill={g('skin')} /><path d="M24.500 4c3 0 3.500 4 4 9L34 27l-7 9-2.500-3z" fill={g('skin')} />{line('M24 6v27', '#A8693F', 1.200)}
    </>
  ),
  '🔴': dot('red'),
  '🟢': dot('green'),
  '🔵': dot('blue'),
};
ART['❌'] = <><circle cx="24" cy="24" r="20" fill={g('red')} />{shine('M8 21C9 12 16 6 24 6s14 5 16 11C30 14 18 15 8 21z', 0.3)}{line('m17 17 14 14M31 17 17 31', '#fff', 5)}</>;
ART['📂'] = ART['📁'];
ART['⏱'] = ART['🕐'];

const plain = (emoji) => String(emoji).replace(/\uFE0F/g, '');

export default function Icon({ e, size = '1.35em', className = '' }) {
  const art = ART[plain(e)];
  if (!art) return <>{e}</>;
  return <svg className={`ic ${className}`} width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">{art}</svg>;
}

const FIRST = new RegExp(`^(${Object.keys(ART).sort((a, b) => b.length - a.length).join('|')})\\uFE0F?\\s*`, 'u');

// '📄 Documents (2)' -> the drawn icon, then the words. Other text is returned unchanged.
export function withIcon(label) {
  const match = typeof label === 'string' && label.match(FIRST);
  return match ? <><Icon e={match[1]} />{label.length > match[0].length ? ` ${label.slice(match[0].length)}` : ''}</> : label;
}
