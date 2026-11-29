// Full-screen mascot celebration, used for chores, purchases and (later) games.
import { mascotSVG, playMascot } from './mascot.js';
import { sound, haptic, confetti } from './fx.js';
import { esc, openSheet } from './ui.js';

// gains: [{ text, kind: 'money' | 'token' | 'spend' }]
// emoji + fromEl: an emoji flies from that element into the mascot's mouth first.
export function celebrate({ text, gains = [], emoji = null, fromEl = null, onClose = () => {} }) {
  const overlay = document.createElement('div');
  overlay.className = 'celebrate';
  overlay.innerHTML = `
    <div class="celebrate-mascot">${mascotSVG()}</div>
    <div class="celebrate-text">${esc(text)}</div>
    <div class="celebrate-gains">
      ${gains.map((g) => `<span class="gain ${g.kind || 'money'}">${esc(g.text)}</span>`).join('')}
    </div>
    <p class="tap-hint">Tap to keep going</p>`;
  document.body.appendChild(overlay);
  const svg = overlay.querySelector('.mascot');
  haptic(20); // iPhones only allow haptics during the tap itself, so buzz now

  let flyer = null;
  const from = fromEl?.getBoundingClientRect();
  if (emoji && from) {
    flyer = document.createElement('div');
    flyer.className = 'flyer';
    flyer.textContent = emoji;
    flyer.style.left = `${from.left + from.width / 2}px`;
    flyer.style.top = `${from.top + from.height / 2}px`;
    document.body.appendChild(flyer);
  }

  // Force a layout so the transitions below start from the initial styles.
  const mouth = overlay.querySelector('.m-mouth').getBoundingClientRect();
  void overlay.offsetWidth;
  overlay.classList.add('open');

  if (flyer) {
    const dx = mouth.left + mouth.width / 2 - (from.left + from.width / 2);
    const dy = mouth.top + mouth.height / 2 - (from.top + from.height / 2);
    flyer.style.transform = `translate(${dx}px, ${dy}px) scale(0.3) rotate(320deg)`;
    flyer.style.opacity = '0';
    setTimeout(() => {
      playMascot(svg, 'chomp', 700);
      sound('chomp');
      haptic([10, 60, 10, 60, 10]);
    }, 450);
  }

  setTimeout(() => {
    flyer?.remove();
    playMascot(svg, 'dance', 1800);
    overlay.classList.add('gains');
    sound(gains.some((g) => g.kind === 'spend') ? 'tada' : 'coin');
    confetti({ y: 0.45 });
  }, flyer ? 1050 : 250);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.classList.remove('open');
    setTimeout(() => overlay.remove(), 300);
    onClose();
  };
  setTimeout(() => overlay.addEventListener('click', close), 900);
  setTimeout(close, flyer ? 4200 : 3400);
}

// Friendly placeholder for features from later stages.
export function comingSoon(msg) {
  sound('gentle');
  openSheet(`
    <div class="center">
      <div class="sheet-mascot">${mascotSVG('encourage')}</div>
      <h2>Coming soon!</h2>
      <p class="muted">${esc(msg)}</p>
      <button class="btn primary wide" data-action="close-sheet">OK</button>
    </div>`);
}
