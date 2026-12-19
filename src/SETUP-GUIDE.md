# Ashraf AI Trading Pro v5 - Setup Guide (Hinglish)

## 0. Sabse pehle: kya chalega aur kya nahi
- **App bina backend ke bhi chalta hai** (GitHub Pages par): chat, CSV/XLSX import, weekly/monthly, backtest, charts, history. Ye sab aapke phone ke browser me local save hota hai.
- **Angel One ka connection sirf backend (server) ke saath chalega.** GitHub Pages par API key/secret safe nahi rakh sakte, isliye wahan Angel features band rehte hain.
- **Angel One ka code abhi sirf nakli (mock) Angel One ke against test hua hai.** Asli login, asli data aur asli WebSocket packet format maine test nahi kiya. Pehli baar chalane par kuch adjust karna pad sakta hai.

## 1. Angel One par kya chahiye (aap ko karna hai)
1. Angel One trading account (aapke paas hai) aur SmartAPI access: https://smartapi.angelone.in par login karke **My Apps -> Create App**.
2. App type **Publisher / Market feed + Historical** jaisa jo option dikhe chuniye. **Redirect URL**: `https://<aapka-domain>/api/angel/callback`
3. **API Key** copy karein. Secret key app me kahin nahi daalni; is design me sirf API Key chahiye.
4. **Static IP:** Angel One ke niyam ke mutabiq server ka static public IP SmartAPI app me register karna pad sakta hai. Mujhe confirm nahi hua ki ye market-data/historical APIs par bhi lagta hai. Angel One ke current document ya support se confirm karein.
5. Login Angel One ke apne page par hota hai (password/PIN/TOTP wahin daalte hain). **Is app me password ya OTP kabhi nahi poocha jata.**
6. Market data aur historical access aapke account/app permissions par depend karta hai. Agar error aaye to app me wahi error dikhta hai; kuch fake nahi dikhaya jata.

## 2. Backend deploy (Oracle Always Free VM, ₹0 ka raasta)
Ye raasta maine documentation se samjha hai; sign-up ke liye card maangi ja sakti hai (verify nahi kar paya). Kuch bhi automatic kharid nahi hota. Free-tier ki limits Oracle badal sakta hai, khud check karein.
1. VM banayein (Ubuntu), **reserved public IP** lagayein, ports 80 aur 443 security list me kholein.
2. Free domain: DuckDNS par `naam.duckdns.org` ko VM ke IP par point karein.
3. Project ZIP VM par copy karke unzip karein, phir:
       node build.mjs                      # ya app ZIP se dist/ folder use karein
       sudo bash server/setup.sh naam.duckdns.org
       sudo nano /opt/ashraf/server/.env   # APP_PASSWORD, ANGEL_API_KEY, ANGEL_CLIENT_CODE, PUBLIC_IP bharein
       sudo systemctl restart ashraf
4. Browser me `https://naam.duckdns.org` kholein, APP_PASSWORD daalein, phir **Angel One Connection -> Connect**.
5. Session raat 12 baje (IST) expire hota hai. Subah ek baar phir Connect karna hoga.

## 3. Optional AI (paid ho sakta hai)
`.env` me `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` (koi bhi OpenAI-compatible provider) bharein. Khali chhodne par app AI ke bina chalta hai. AI sirf rules suggest/explain karta hai; numbers hamesha deterministic engine se aate hain. Cost provider ke hisaab se lagegi; free tier maine verify nahi kiya. **AI part asli provider ke saath test nahi hua.**

## 4. GitHub update
1. Purane repo me `dist/` ka content (app ZIP ke andar ki files) replace karein, ya source ZIP upload karein.
2. **`.env`, `.session.enc`, backup JSON kabhi commit na karein** (`.gitignore` me hain).
3. GitHub Pages par sirf frontend chalega (Angel features band). Poora kaam karne ke liye backend wala address use karein.

## 5. Purana data naye address par le jana
Browser storage har web address ka alag hota hai. Purane address par **Settings -> Export backup**, naye address par **Settings -> Restore backup**. Restore mojooda data ko overwrite nahi karta.

## 6. Android par install / update
- Chrome me address kholein -> menu -> **Install app / Add to Home screen**.
- Naya version aane par app ke andar **"Update"** toast aata hai; use tap karein. Tap karne tak purana version chalta rehta hai, isliye app atakta nahi.
- Asli Android phone par install/update maine test nahi kiya (sirf emulation).

## 7. Cost (anumaan)
| Cheez | Kharcha |
|---|---|
| App + backend code | ₹0 |
| Oracle Always Free VM | ₹0 agar free tier me rahe (verify karein) |
| DuckDNS domain | free (verify karein) |
| Angel One SmartAPI | Angel ki current shartein khud check karein |
| AI model | optional; provider ke hisaab se |
Kuch bhi automatic purchase ya activate nahi hota.
