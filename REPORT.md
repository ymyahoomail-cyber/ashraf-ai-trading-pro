# Ashraf AI Trading Pro v5.1 — Change and Test Report

## Changes in this update
- Added a no-API-key Yahoo Finance search and historical chart fallback on the server.
- When there is no active Angel One session, `/api/instruments` and `/api/candles` use the public fallback.
- When a valid Angel One session is active, the existing Angel One historical/instrument routes remain available.
- Updated the UI to describe the data source instead of requiring Angel One to download history.
- Kept CSV/XLSX import, local storage, weekly/monthly aggregation, charts, scanner and backtesting code intact.
- Added clear limitations: Yahoo endpoints are unofficial, may be delayed/rate-limited/blocked/changed, and do not provide guaranteed tick-by-tick live data.

## Checks performed in this session
- `node --check server/server.mjs` — passed.
- Mocked backend smoke test — passed for app unlock, provider status, NSE instrument search mapping, and OHLCV candle mapping.

## Not verified
- Full frontend build and TypeScript compile (npm dependency installation timed out in this environment).
- Real Yahoo Finance requests from Render, including rate limits and symbol coverage.
- Real Angel One login, historical feed or WebSocket.
- Real Android PWA update behavior.

## Important data limitations
- Yahoo Finance endpoints are unofficial and may stop working without notice.
- Daily history is requested up to five years, subject to provider availability.
- Intraday history has shorter provider limits; 1m, 5m/15m/30m, and 1h are restricted to recent periods. The 3m interval is not supported by the public fallback.
- No guaranteed real-time quotes or order placement are provided by this fallback.

## v5.1.1 date-range correction
- Fixed the default download range: when the chat query has no explicit year selection, it now requests the most recent 3 years instead of requesting all data since 2000.
- This addresses the `Yahoo Finance currently limits 1d history` message caused by the overly old default date range.
- Added a regression test for the null-years default range.
- Verified the date-range calculation with a standalone Node check.
- Full npm tests/build remain unverified because `esbuild` is not installed in this environment; do not treat this ZIP as fully build-tested.
