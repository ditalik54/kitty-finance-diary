# Kitty Finance Diary 🎀

Personal finance diary: PLN / USD / EUR wallets, income & expenses, currency exchange journal, debts, history, settings.

Stack: React 19 + TypeScript + Tailwind CSS 4 + Lucide + Recharts + IndexedDB (idb) + decimal.js + zustand.

## Run
    npm install
    npm run dev        # development
    npm test           # domain + persistence scenarios (vitest, fake-indexeddb)
    npm run build      # one self-contained file: dist/index.html

## Structure
- `src/domain`   types, ledger (balances derived from records), reports, history, backup/CSV — no UI
- `src/lib`      decimal money helpers, dates
- `src/storage`  StorageAdapter interface; IndexedDB (default), localStorage and memory fallbacks; optional opt-in private cloud sync
- `src/state`    zustand store (validate → persist → publish), UI state, hash routing
- `src/features` one folder per section, forms included
- `src/components` UI primitives and layout

Money is stored as decimal strings and only computed with Decimal. Wallet balances are never stored: they are recomputed from transactions and debts, so edits and deletes always stay consistent.
