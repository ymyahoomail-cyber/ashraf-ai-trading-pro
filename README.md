# Ashraf AI Trading Pro v5

Chat-style NSE/BSE pattern analysis. Calculations are deterministic JavaScript (no AI guessing numbers).
Market-data provider: **Yahoo Finance unofficial chart/search endpoints** (no API key; may be delayed, rate-limited, or change). Angel One remains an optional authenticated provider when a valid session is configured.

## Data provider notes
- Yahoo Finance chart/search endpoints are unofficial and may be delayed, rate-limited, blocked, or changed. No guaranteed real-time data.
- Daily history is requested up to five years; intraday availability is more limited. CSV/XLSX import remains the dependable user-controlled path.

## Layout
- `src/`      frontend (React + TypeScript, esbuild, Web Worker for scans)
- `server/`   backend (Node 22, zero npm dependencies): app lock, Angel One login, history, WebSocket, optional AI proxy
- `tests/`    unit tests + backend tests (backend tests use a MOCK Angel One)
- `public/`   PWA manifest, icons, service worker template
- `sample-data/` synthetic test files (NOT market data)

## Commands
    node build.mjs      # builds dist/
    node test.mjs       # 33 tests (needs the `ws` package for the backend tests: npm i -D ws)
    cd server && cp .env.example .env && node server.mjs

## Security rules enforced in code
- API key, secret-like values, feed token and JWT live only in server env / server memory. Session file is AES-256-GCM encrypted.
- Browser never receives a broker token (checked in the browser test: localStorage, cookies, IndexedDB).
- No broker password or OTP is ever asked for or stored; login happens on Angel One's own page.
- `.env` and backups are in `.gitignore`. Never commit them.

See SETUP-GUIDE.md for deployment and REPORT.md for test and performance results.
