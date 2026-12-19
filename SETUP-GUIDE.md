# Ashraf AI Trading Pro v5.1 — Setup Guide (Hinglish)

## Abhi ka setup
- Aapka Render Web Service pehle se bana hua hai; use dobara banane ki zaroorat nahi.
- Build Command: `npm install && npm run build`
- Start Command: `node server/server.mjs`
- `APP_PASSWORD` (kam se kam 12 characters) aur `HOST=0.0.0.0` Render Environment mein rehne chahiye.
- Yahoo Finance ke unofficial search/chart endpoints se historical data download ka option add kiya gaya hai. Iske liye Angel One API key, Client Code ya Static IP ki zaroorat nahi.

## Data limitations
- Yahoo Finance endpoint unofficial hai; access kabhi bhi rate-limit, block ya change ho sakta hai.
- Daily history ke liye app 5 years tak request karta hai; intraday history provider ke chhote time limits ke andar hi chalegi. 1m data lagbhag 7 din, 5m/15m/30m lagbhag 60 din, aur 1h lagbhag 730 din tak limited hai. Provider actual availability badal sakta hai.
- `3m` interval provider se supported nahi hai.
- Is source se guaranteed real-time/tick-by-tick feed nahi milti. Live price feature tabhi dikhega jab Angel One session active ho.
- Weekly aur monthly candles app daily candles se calculate karta hai.
- Exact historical records ke liye NSE/BSE CSV/XLSX upload use karein. CSV/XLSX, charts, scanner, backtesting aur saved analysis local browser storage mein kaam karte hain.

## Deploy update
1. Updated source repository mein upload karein (GitHub par).
2. Render automatically deploy karega; ya Manual Deploy se latest commit deploy karein.
3. Deploy status `Live` hone ke baad Render URL open karein.
4. Data Source page par apna `APP_PASSWORD` enter karke app unlock karein.
5. Chat mein stock symbol (jaise RELIANCE, TCS, INFY) likhein aur Download market data dabayein.

## Security
- `APP_PASSWORD` ko GitHub par kabhi commit na karein.
- Angel One API Key / secrets / PIN / TOTP chat mein share na karein.
- Koi bhi real API credential frontend code mein na rakhein.
