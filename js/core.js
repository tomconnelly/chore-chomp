// App state holder and screen router.
import { save } from './persist.js';
import { setScreenActions, closeSheet, toast } from './ui.js';
import { setMuted, sound } from './fx.js';

// Keep in step with VERSION in sw.js.
export const APP_VERSION = '1.2.1';

export const app = {
  state: null,
  screen: null,
  params: {},
  parentUnlocked: false,
};

const screens = {};

export function registerScreen(name, render) {
  screens[name] = render;
}

export function go(name, params = {}) {
  closeSheet();
  app.screen = name;
  app.params = params;
  render();
  window.scrollTo(0, 0);
}

export function render() {
  const root = document.getElementById('app');
  const fn = screens[app.screen];
  if (!fn) return;
  setScreenActions({});
  root.dataset.screen = app.screen;
  const screen = app.screen;
  const actions = fn(root, app.params) || {};
  // A screen may redirect (go) while rendering; the redirect has already set its own actions.
  if (app.screen === screen) setScreenActions(actions);
}

// Save after every change. Warn loudly if the phone refused the write.
export function commit() {
  if (!save(app.state)) toast('⚠️ Couldn’t save on this phone. Make a backup in parent mode.', 4000);
}

// Sound on/off button (handy at the shops). Flips in place without re-rendering,
// so a half-typed price or answer isn't lost.
export function soundButtonHTML() {
  const muted = app.state.settings.muted;
  return `<button class="icon-btn sound-btn" data-action="toggle-sound" aria-label="${muted ? 'Turn sound on' : 'Turn sound off'}">${muted ? '🔇' : '🔊'}</button>`;
}

export function toggleSound(el) {
  const muted = !app.state.settings.muted;
  app.state.settings.muted = muted;
  setMuted(muted);
  commit();
  document.querySelectorAll('.sound-btn').forEach((b) => {
    b.textContent = muted ? '🔇' : '🔊';
    b.setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off');
  });
  sound('tap');
}
