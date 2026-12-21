import sys
import pandas as pd
import numpy as np

def run_backtest(input_csv, initial_capital=100000.0):
    df = pd.read_csv(input_csv)
    df["Date"] = pd.to_datetime(df["Date"])
    df = df.sort_values(["Symbol", "Date"]).reset_index(drop=True)

    # Warm-up rows jahan Supertrend blank hai unhe hatao
    df = df.dropna(subset=["Supertrend", "Direction"]).copy()
    df["Direction"] = df["Direction"].astype(int)

    trades = []
    summary = []

    for symbol, g in df.groupby("Symbol"):
        g = g.reset_index(drop=True)
        if len(g) < 2:
            continue

        in_trade = False
        pending_entry = False
        trigger_high = 0.0
        entry_date = None
        entry_price = 0.0
        sym_trades = []

        for i in range(1, len(g)):
            prev_dir = g.loc[i - 1, "Direction"]
            curr_dir = g.loc[i, "Direction"]
            curr_date = g.loc[i, "Date"]
            curr_high = float(g.loc[i, "High"])
            curr_close = float(g.loc[i, "Close"])

            # 1. BUY SETUP: Direction -1 se 1 (Bullish flip) -> flip candle ka High mark karo
            if not in_trade and prev_dir == -1 and curr_dir == 1:
                pending_entry = True
                trigger_high = curr_high
                continue

            # 2. PENDING ENTRY CHECK: Jab tak green hai, High break hote hi trigger_high par entry
            if not in_trade and pending_entry:
                if curr_dir == -1:
                    pending_entry = False
                    trigger_high = 0.0
                elif curr_high > trigger_high:
                    in_trade = True
                    pending_entry = False
                    entry_date = curr_date
                    entry_price = trigger_high

            # 3. SELL SIGNAL: Direction 1 se -1 (Bearish flip)
            if in_trade and prev_dir == 1 and curr_dir == -1:
                exit_date = curr_date
                exit_price = curr_close
                pnl_pct = ((exit_price - entry_price) / entry_price) * 100.0
                trade = {
                    "Symbol": symbol,
                    "Entry_Date": entry_date.strftime("%Y-%m-%d %H:%M:%S"),
                    "Entry_Price": round(entry_price, 2),
                    "Exit_Date": exit_date.strftime("%Y-%m-%d %H:%M:%S"),
                    "Exit_Price": round(exit_price, 2),
                    "PnL_Pct": round(pnl_pct, 2),
                    "Result": "WIN" if pnl_pct > 0 else "LOSS",
                }
                trades.append(trade)
                sym_trades.append(trade)
                in_trade = False

        if sym_trades:
            pnls = [t["PnL_Pct"] for t in sym_trades]
            wins = sum(1 for p in pnls if p > 0)
            total_trades = len(pnls)
            win_rate = (wins / total_trades) * 100.0
            total_return_pct = (np.prod([1 + p / 100.0 for p in pnls]) - 1) * 100.0
            summary.append({
                "Symbol": symbol,
                "Total_Trades": total_trades,
                "Wins": wins,
                "Losses": total_trades - wins,
                "Win_Rate_Pct": round(win_rate, 2),
                "Compounded_Return_Pct": round(total_return_pct, 2),
                "Avg_Trade_Pct": round(float(np.mean(pnls)), 2),
            })

    trades_df = pd.DataFrame(trades)
    summary_df = pd.DataFrame(summary).sort_values(
        by="Compounded_Return_Pct", ascending=False
    ) if summary else pd.DataFrame()

    trades_df.to_csv("backtest_trades.csv", index=False)
    summary_df.to_csv("backtest_summary.csv", index=False)

    print(f"Done! Total symbols with trades: {len(summary_df)}")
    print(f"Total trades: {len(trades_df)}")
    if len(trades_df) > 0:
        overall_win = (trades_df["Result"] == "WIN").mean() * 100.0
        print(f"Overall Win Rate: {overall_win:.2f}%")

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python backtest_engine.py <supertrend_csv>")
        sys.exit(1)
    run_backtest(sys.argv[1])
