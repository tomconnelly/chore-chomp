// App state holder and screen router.
import { save } from './persist.js';
import { setScreenActions, closeSheet, toast } from './ui.js';

// Keep in step with VERSION in sw.js.
export const APP_VERSION = '0.4.0';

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
