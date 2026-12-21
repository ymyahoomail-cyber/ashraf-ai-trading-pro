import gc
import os
import sys
import pandas as pd
import numpy as np
import yfinance as yf


def calc_supertrend(df, period=6, multiplier=1.5):
    df = df.copy().sort_values("Date").reset_index(drop=True)
    if len(df) < period + 2:
        return pd.DataFrame()

    h, l, c = df["High"].values, df["Low"].values, df["Close"].values
    prev_c = np.roll(c, 1)
    prev_c[0] = c[0]
    tr = np.maximum(h - l, np.maximum(np.abs(h - prev_c), np.abs(l - prev_c)))
    atr = pd.Series(tr).rolling(period).mean().values
    hl2 = (h + l) / 2.0
    upper = hl2 + multiplier * atr
    lower = hl2 - multiplier * atr

    final_upper = upper.copy()
    final_lower = lower.copy()
    trend = np.ones(len(df), dtype=int)
    supertrend = np.full(len(df), np.nan)

    for i in range(1, len(df)):
        if np.isnan(atr[i]) or np.isnan(atr[i - 1]):
            continue
        if upper[i] < final_upper[i - 1] or c[i - 1] > final_upper[i - 1]:
            final_upper[i] = upper[i]
        else:
            final_upper[i] = final_upper[i - 1]

        if lower[i] > final_lower[i - 1] or c[i - 1] < final_lower[i - 1]:
            final_lower[i] = lower[i]
        else:
            final_lower[i] = final_lower[i - 1]

        if trend[i - 1] == 1 and c[i] < final_lower[i]:
            trend[i] = -1
        elif trend[i - 1] == -1 and c[i] > final_upper[i]:
            trend[i] = 1
        else:
            trend[i] = trend[i - 1]

        supertrend[i] = final_lower[i] if trend[i] == 1 else final_upper[i]

    df["Supertrend"] = supertrend
    df["Direction"] = trend
    return df


def fetch_timeframe(
    symbols_csv="Backtest_Weekly_super.csv",
    interval="5m",
    period="60d",
    output_dir="data",
    batch_size=50,
    st_period=6,
    st_multiplier=1.5,
):
    if not os.path.exists(symbols_csv):
        raise FileNotFoundError(f"{symbols_csv} nahi mili!")

    os.makedirs(output_dir, exist_ok=True)
    symbols = pd.read_csv(symbols_csv)["Symbol"].dropna().astype(str).unique()
    tickers = [s if s.endswith(".NS") else f"{s}.NS" for s in symbols]

    name = f"{interval}_{period}"
    ohlc_file = os.path.join(output_dir, f"{name}_ohlc.csv")
    st_file = os.path.join(output_dir, f"{name}_supertrend.csv")

    for f in (ohlc_file, st_file):
        if os.path.exists(f):
            os.remove(f)

    first_ohlc, first_st = True, True
    total_stocks = 0
    total_st_rows = 0
    is_intraday = interval in ("1m", "2m", "5m", "15m", "30m", "60m", "90m", "1h")
    dt_fmt = "%Y-%m-%d %H:%M" if is_intraday else "%Y-%m-%d"
    auto_adjust = os.getenv("YF_AUTO_ADJUST", "0").strip().lower() in ("1", "true", "yes")

    for i in range(0, len(tickers), batch_size):
        batch = tickers[i:i + batch_size]
        try:
            data = yf.download(
                batch,
                period=period,
                interval=interval,
                auto_adjust=auto_adjust,
                group_by="ticker",
                progress=False,
                threads=True,
                timeout=30,
            )
        except Exception as e:
            print(f"Batch error {i}: {e}")
            continue

        batch_ohlc, batch_st = [], []
        for t in batch:
            sym = t.replace(".NS", "")
            try:
                if len(batch) == 1:
                    d = data.dropna(how="all").copy()
                else:
                    if t not in data:
                        continue
                    d = data[t].dropna(how="all").copy()
                if d.empty:
                    continue

                d = d.reset_index()
                dt_col = "Datetime" if "Datetime" in d.columns else "Date"
                d["Date"] = pd.to_datetime(d[dt_col])
                if d["Date"].dt.tz is not None:
                    d["Date"] = d["Date"].dt.tz_convert("Asia/Kolkata").dt.tz_localize(None)
                d["Symbol"] = sym
                d = d[["Symbol", "Date", "Open", "High", "Low", "Close", "Volume"]]

                st = calc_supertrend(d, st_period, st_multiplier)
                d["Date"] = d["Date"].dt.strftime(dt_fmt)
                batch_ohlc.append(d)
                if not st.empty:
                    st["Date"] = st["Date"].dt.strftime(dt_fmt)
                    batch_st.append(st)
                    total_st_rows += len(st)
                total_stocks += 1
            except Exception:
                continue

        if batch_ohlc:
            pd.concat(batch_ohlc, ignore_index=True).to_csv(
                ohlc_file, mode="a", index=False, header=first_ohlc
            )
            first_ohlc = False
        if batch_st:
            pd.concat(batch_st, ignore_index=True).to_csv(
                st_file, mode="a", index=False, header=first_st
            )
            first_st = False

        print(f"{name} batch {i // batch_size + 1} done ({min(i + batch_size, len(tickers))}/{len(tickers)})")
        del data, batch_ohlc, batch_st
        gc.collect()

    print(f"COMPLETE {name}! Stocks: {total_stocks} | Supertrend rows: {total_st_rows}")


if __name__ == "__main__":
    tf = sys.argv[1] if len(sys.argv) > 1 else "5m"
    per = sys.argv[2] if len(sys.argv) > 2 else "60d"
    fetch_timeframe(interval=tf, period=per)
