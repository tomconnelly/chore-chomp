// Chompy, the purple monster. Pure SVG; animations live in CSS (.mascot.*).

let n = 0;

export function mascotSVG(extraClass = '') {
  const id = `m${++n}`;
  return `
<svg class="mascot idle ${extraClass}" viewBox="0 0 200 200" aria-hidden="true">
  <defs>
    <radialGradient id="${id}b" cx="40%" cy="30%" r="75%">
      <stop offset="0" stop-color="#b48cff"/>
      <stop offset="0.55" stop-color="#8b5cf6"/>
      <stop offset="1" stop-color="#5b21b6"/>
    </radialGradient>
    <linearGradient id="${id}h" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ff8fd1"/>
      <stop offset="1" stop-color="#ec4899"/>
    </linearGradient>
  </defs>
  <ellipse class="m-shadow" cx="100" cy="188" rx="52" ry="7" fill="#000" opacity=".28"/>
  <g class="m-whole">
    <g class="m-foot m-foot-l"><ellipse cx="74" cy="176" rx="18" ry="10" fill="#5b21b6"/></g>
    <g class="m-foot m-foot-r"><ellipse cx="126" cy="176" rx="18" ry="10" fill="#5b21b6"/></g>
    <g class="m-arm m-arm-l"><ellipse cx="34" cy="118" rx="12" ry="20" fill="#7c3aed" transform="rotate(25 34 118)"/></g>
    <g class="m-arm m-arm-r"><ellipse cx="166" cy="118" rx="12" ry="20" fill="#7c3aed" transform="rotate(-25 166 118)"/></g>
    <g class="m-body">
      <path d="M58 40 L50 12 Q49 6 55 9 L78 30 Z" fill="url(#${id}h)"/>
      <path d="M142 40 L150 12 Q151 6 145 9 L122 30 Z" fill="url(#${id}h)"/>
      <path d="M100 22 C152 22 172 62 170 108 C168 152 140 180 100 180 C60 180 32 152 30 108 C28 62 48 22 100 22 Z" fill="url(#${id}b)"/>
      <ellipse cx="100" cy="146" rx="40" ry="26" fill="#c4a5ff" opacity=".35"/>
      <g class="m-eyes">
        <g class="m-eye">
          <ellipse cx="74" cy="84" rx="19" ry="21" fill="#fff"/>
          <circle class="m-pupil" cx="77" cy="88" r="10" fill="#14101f"/>
          <circle cx="81" cy="83" r="3.5" fill="#fff"/>
        </g>
        <g class="m-eye">
          <ellipse cx="126" cy="84" rx="19" ry="21" fill="#fff"/>
          <circle class="m-pupil" cx="123" cy="88" r="10" fill="#14101f"/>
          <circle cx="127" cy="83" r="3.5" fill="#fff"/>
        </g>
      </g>
      <ellipse cx="54" cy="116" rx="11" ry="7" fill="#ff7ac6" opacity=".6"/>
      <ellipse cx="146" cy="116" rx="11" ry="7" fill="#ff7ac6" opacity=".6"/>
      <g class="m-mouth">
        <ellipse cx="100" cy="128" rx="30" ry="22" fill="#2a0f3d"/>
        <ellipse cx="100" cy="142" rx="17" ry="8" fill="#ff5fb0"/>
        <path d="M80 110 L86 121 L92 109 Z" fill="#fff"/>
        <path d="M108 109 L114 121 L120 110 Z" fill="#fff"/>
      </g>
    </g>
  </g>
</svg>`;
}

const ANIMS = ['idle', 'chomp', 'dance', 'encourage', 'happy'];

// Plays a one-off animation then returns to idle.
export function playMascot(el, anim, ms = 1600) {
  const svg = el?.matches?.('.mascot') ? el : el?.querySelector('.mascot');
  if (!svg) return;
  svg.classList.remove(...ANIMS);
  void svg.getBoundingClientRect(); // restart CSS animation
  svg.classList.add(anim);
  clearTimeout(svg._t);
  if (anim !== 'idle') svg._t = setTimeout(() => {
    svg.classList.remove(anim);
    svg.classList.add('idle');
  }, ms);
}
