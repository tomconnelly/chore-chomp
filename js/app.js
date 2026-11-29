// Entry point: load saved data, pick the first screen, wire up app-wide events.
import { app, go, render } from './core.js';
import { load, fresh, requestPersistence } from './persist.js';
import { setMuted, unlockAudio } from './fx.js';
import { sheetOpen } from './ui.js';
import './kid.js';
import './parent.js';

function boot() {
  const saved = load();
  app.state = saved || fresh();
  setMuted(app.state.settings.muted);

  if (!saved) go('setup');
  else if (!app.state.child.name) go('setup', { step: 'name' });
  else if (!app.state.pin) go('setup', { step: 'pin' });
  else go('home');

  document.addEventListener('pointerdown', unlockAudio, { capture: true });

  // Phone locked or app switched: lock parent mode, and refresh the home screen
  // on return so daily chores reset after midnight.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      app.parentUnlocked = false;
      return;
    }
    if (app.screen?.startsWith('parent')) go('home');
    else if (app.screen === 'home' && !sheetOpen() && !document.querySelector('.celebrate')) render();
  });

  requestPersistence();
  registerServiceWorker();
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  // Local development: skip the offline cache so edits show up on reload (add ?sw to test it).
  if (location.hostname === 'localhost' && !location.search.includes('sw')) return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdateBanner(worker);
      });
    });
  });
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    reloaded = true;
    location.reload();
  });
}

function showUpdateBanner(worker) {
  const el = document.createElement('button');
  el.className = 'update-banner';
  el.textContent = '✨ New version ready. Tap to update.';
  el.onclick = () => worker.postMessage('skipWaiting');
  document.body.appendChild(el);
}

boot();
