# Chore Chomp

A chores and pocket-money web app for one child, with maths games to boost her balance. Mobile-first PWA, no backend: all data stays on the device (localStorage), with JSON backup/restore.

Live: https://tomconnelly.github.io/chore-chomp/

## Run locally

    npm run serve        # http://localhost:8000 (offline cache disabled on localhost; add ?sw to test it)
    npm test             # data-logic tests (needs Node 20+)
    tools/make-icons.sh  # re-render icons from the mascot SVG (needs Chrome)

## Releasing

Bump `APP_VERSION` in `js/core.js` **and** `VERSION` in `sw.js`, then push to `main`. Installed copies show "New version ready" on next launch.

## Layout

- `js/store.js`: pure data logic (money in cents; balance and tokens derived from the transaction list)
- `js/persist.js`: localStorage, PIN hashing (PBKDF2), backup files
- `js/kid.js`: child's screens · `js/parent.js`: setup and parent mode
- `js/mascot.js`, `js/fx.js`, `js/ui.js`: mascot SVG, sound/haptics/confetti, UI helpers

Font: Fredoka (SIL OFL, see `fonts/OFL.txt`).
