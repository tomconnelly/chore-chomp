// Sound effects (synthesised, no audio files), haptics and confetti.

let ctx = null;
let muted = false;

export function setMuted(m) {
  muted = m;
}

// iOS only allows audio after a user gesture, so this is called on the first tap.
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, start, dur, { type = 'sine', vol = 0.2, slideTo = null } = {}) {
  const t0 = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

const SOUNDS = {
  tap: () => tone(660, 0, 0.06, { vol: 0.08 }),
  chomp: () => {
    for (let i = 0; i < 3; i++) tone(260, i * 0.17, 0.12, { type: 'triangle', vol: 0.3, slideTo: 90 });
  },
  coin: () => {
    tone(988, 0, 0.09, { type: 'square', vol: 0.06 });
    tone(1319, 0.08, 0.3, { type: 'square', vol: 0.06 });
  },
  tada: () => {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.28, { type: 'triangle', vol: 0.18 }));
  },
  gentle: () => {
    tone(392, 0, 0.22, { vol: 0.12 });
    tone(440, 0.18, 0.3, { vol: 0.12 });
  },
  levelup: () => {
    [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.07, 0.2, { type: 'square', vol: 0.05 }));
  },
  nope: () => tone(220, 0, 0.15, { type: 'triangle', vol: 0.15, slideTo: 180 }),
};

export function sound(name) {
  if (muted || !ctx || !SOUNDS[name]) return;
  try {
    SOUNDS[name]();
  } catch {
    /* ignore */
  }
}

// ---------- haptics ----------
// iOS Safari has no vibration API. Since iOS 18, toggling an <input switch>
// gives a light tap, so a hidden one is clicked. Other phones use vibrate().

let hapticLabel = null;

export function haptic(pattern = 10) {
  if (navigator.vibrate) {
    navigator.vibrate(pattern);
    return;
  }
  if (!hapticLabel) {
    const id = 'haptic-switch';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = id;
    input.setAttribute('switch', '');
    hapticLabel = document.createElement('label');
    hapticLabel.htmlFor = id;
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none';
    wrap.append(input, hapticLabel);
    document.body.appendChild(wrap);
  }
  hapticLabel.click();
}

// ---------- confetti ----------

const COLOURS = ['#3b82f6', '#60a5fa', '#8b5cf6', '#a78bfa', '#ec4899', '#f9a8d4', '#ffffff'];

export function confetti({ x = 0.5, y = 0.4, count = 110, spread = 1 } = {}) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'confetti';
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  document.body.appendChild(canvas);
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr);

  const parts = Array.from({ length: count }, () => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1 * spread;
    const speed = 7 + Math.random() * 9;
    return {
      x: x * w,
      y: y * h,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 6 + Math.random() * 7,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      colour: COLOURS[(Math.random() * COLOURS.length) | 0],
      round: Math.random() < 0.3,
    };
  });

  const start = performance.now();
  function frame(now) {
    const elapsed = now - start;
    g.clearRect(0, 0, w, h);
    for (const p of parts) {
      p.vy += 0.32;
      p.vx *= 0.985;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      g.save();
      g.globalAlpha = Math.max(0, 1 - elapsed / 2600);
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.fillStyle = p.colour;
      if (p.round) {
        g.beginPath();
        g.arc(0, 0, p.size / 2, 0, Math.PI * 2);
        g.fill();
      } else {
        g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      }
      g.restore();
    }
    if (elapsed < 2600) requestAnimationFrame(frame);
    else canvas.remove();
  }
  requestAnimationFrame(frame);
}

// Animates a number in an element from one cents value to another.
export function countUp(el, fromCents, toCents, format, ms = 900) {
  if (!el) return;
  const start = performance.now();
  function frame(now) {
    const t = Math.min(1, (now - start) / ms);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = format(Math.round(fromCents + (toCents - fromCents) * eased));
    if (t < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  // Animation frames pause in background tabs; make sure the final value lands.
  setTimeout(() => { el.textContent = format(toCents); }, ms + 100);
}
