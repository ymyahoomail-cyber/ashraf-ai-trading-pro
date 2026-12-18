# Testing and Performance Report (v5)

## What was tested
**Automated: `node test.mjs` -> 33 pass, 0 fail**
- 22 unit tests: CSV/XLSX import, weekly/monthly aggregation, scanner correctness (checked earlier against an independent Python implementation on 6,000 candles), no look-ahead, indicators, Hindi/Hinglish parsing, chat flow, XLSX export, and a 400,000-candle scan.
- 11 backend tests against a **MOCK Angel One**: app lock, login-state check, wrong-account rejection, no token leaks, instrument search, candles with rate-limit retry, live stream with reconnect, provider/time expiry, disconnect, CSRF header, path traversal.

**Browser end-to-end (Chromium, Pixel 7 emulation, mock Angel One):** migration of old data, new chat, stock and rules cards, scan, follow-ups, CSV/XLSX export, save, reopen, attach XLSX, rename/delete, backup (no secrets), light theme, connect/live price/disconnect, no browser-stored token, offline start from service worker, no horizontal overflow at 360 and 1280 px.

## Performance (measured; desktop Chromium on a cloud server, Pixel 7 emulation, NOT a real phone)
| Measure | CPU x1 | CPU x4 throttle |
|---|---|---|
| First contentful paint | 108 ms | 264 ms |
| Input ready | 157 ms | 327 ms |
| Send to user bubble | 288 ms* | 341 ms* |
| JS heap at idle | 9.5 MB | 9.5 MB |
| Longest main-thread task | 0 ms | 92 ms |
| 300,000-candle scan (worker) | 821 ms total, worst UI stall 269 ms, heap 10 MB after | not measured |

*Includes test-harness click and wait overhead, so the real figure is lower but not separately measured.
Build size: 422 KB total (main chunk 211 KB, worker 9.5 KB).

Not measured: chart FPS, memory in very long chats, AI response latency. So "zero lag" or "instant" is **not** claimed. The 269 ms stall during a big scan means the UI is not perfectly smooth in that moment.

## NOT tested (needs your credentials or hardware)
- Real Angel One login, real historical data, real WebSocket packet layout (tick parsing offsets are from my knowledge, only tested on my own mock), real static-IP behaviour.
- A real Android phone, real PWA install, and the update toast.
- AI streaming with a real provider.
- Smoothness of chat scrolling on a phone.

## Completed (implemented and tested as above)
Chat UI (welcome, bubbles, thinking dots, streaming plumbing, New Chat, history search/rename/delete, Saved Analyses, follow-up memory, dark/light, animation toggle with reduced-motion), cards for stock/rules/results in chat, worker scans with progress and cancel, CSV/XLSX import and export, weekly/monthly aggregation, indicators, backup/restore, old-data migration, code splitting, service worker with user-prompted update, backend with encrypted session, app lock, Angel login flow, instrument search, candles with rate limiting, shared WebSocket relayed over SSE, and a "CACHED, not live" label.

## Incomplete or unverified
Everything in the "NOT tested" list, plus: free Oracle/DuckDNS terms not verified, Angel One static-IP applicability unconfirmed, interval day-limits (1m:30 ... 1d:2000) from memory and unconfirmed. Upstox and Zerodha were not used.
