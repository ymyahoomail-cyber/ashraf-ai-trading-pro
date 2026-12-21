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
        flip_date = None
        trigger_high = 0.0
        flip_low = 0.0
        candle_size = 0.0

        entry_date = None
        entry_price = 0.0
        ctc_target = 0.0
        ctc_hit = False
        ctc_date = None
        max_high = 0.0
        sym_trades = []

        for i in range(1, len(g)):
            prev_dir = g.loc[i - 1, "Direction"]
            curr_dir = g.loc[i, "Direction"]
            curr_date = g.loc[i, "Date"]
            curr_high = float(g.loc[i, "High"])
            curr_low = float(g.loc[i, "Low"])
            curr_close = float(g.loc[i, "Close"])

            # 1. BUY SETUP: Direction -1 se 1 (Bullish flip) -> flip candle ka High, Low & Size mark karo
            if not in_trade and prev_dir == -1 and curr_dir == 1:
                pending_entry = True
                flip_date = curr_date
                trigger_high = curr_high
                flip_low = curr_low
                candle_size = max(0.0, curr_high - curr_low)
                continue

            # 2. PENDING ENTRY CHECK: Jab tak green hai, High break hote hi trigger_high par entry
            entered_this_bar = False
            if not in_trade and pending_entry:
                if curr_dir == -1:
                    pending_entry = False
                    flip_date = None
                    trigger_high = 0.0
                    flip_low = 0.0
                    candle_size = 0.0
                elif curr_high > trigger_high and trigger_high > 0:
                    in_trade = True
                    pending_entry = False
                    entered_this_bar = True
                    entry_date = curr_date
                    entry_price = trigger_high
                    ctc_target = entry_price + candle_size
                    ctc_hit = False
                    ctc_date = None
                    max_high = curr_high
                    if candle_size > 0 and curr_high >= ctc_target:
                        ctc_hit = True
                        ctc_date = curr_date

            # 3. TRADE MANAGEMENT: CTC check, Max High, CTC SL aur Red Flip exit
            if in_trade and not entered_this_bar:
                exit_trade = False
                exit_price = curr_close
                exit_reason = ""

                # CTC hit hone ke baad entry price hi SL hai
                if ctc_hit and curr_low <= entry_price:
                    exit_trade = True
                    exit_price = entry_price
                    exit_reason = "CTC_SL"
                else:
                    if curr_high > max_high:
                        max_high = curr_high

                    if not ctc_hit and candle_size > 0 and curr_high >= ctc_target:
                        ctc_hit = True
                        ctc_date = curr_date

                    # Direction 1 se -1 (Bearish flip) -> ST Red exit
                    if curr_dir == -1:
                        exit_trade = True
                        exit_price = curr_close
                        exit_reason = "ST_RED"

                if exit_trade:
                    exit_date = curr_date
                    pnl_pct = ((exit_price - entry_price) / entry_price) * 100.0
                    max_points = max(0.0, max_high - entry_price)
                    max_ctc_mult = (max_points / candle_size) if candle_size > 0 else 0.0

                    if pnl_pct > 0:
                        result = "WIN"
                    elif exit_reason == "CTC_SL":
                        result = "CTC"
                    else:
                        result = "LOSS"

                    trade = {
                        "Symbol": symbol,
                        "Entry_Date": entry_date.strftime("%Y-%m-%d %H:%M:%S"),
                        "Entry_Price": round(entry_price, 2),
                        "Exit_Date": exit_date.strftime("%Y-%m-%d %H:%M:%S"),
                        "Exit_Price": round(exit_price, 2),
                        "PnL_Pct": round(pnl_pct, 2),
                        "Result": result,
                        "Flip_Date": flip_date.strftime("%Y-%m-%d %H:%M:%S"),
                        "Flip_Low": round(flip_low, 2),
                        "Candle_Size_Pts": round(candle_size, 2),
                        "CTC_Target": round(ctc_target, 2),
                        "CTC_Hit": "YES" if ctc_hit else "NO",
                        "CTC_Date": ctc_date.strftime("%Y-%m-%d %H:%M:%S") if ctc_date is not None else "",
                        "Max_High": round(max_high, 2),
                        "Max_Points": round(max_points, 2),
                        "Max_CTC_Multiple": round(max_ctc_mult, 2),
                        "Exit_Reason": exit_reason,
                    }
                    trades.append(trade)
                    sym_trades.append(trade)
                    in_trade = False
                    flip_date = None
                    trigger_high = 0.0
                    flip_low = 0.0
                    candle_size = 0.0

        if sym_trades:
            pnls = [t["PnL_Pct"] for t in sym_trades]
            wins = sum(1 for p in pnls if p > 0)
            losses = sum(1 for t in sym_trades if t["Result"] == "LOSS")
            ctc_hits = sum(1 for t in sym_trades if t["CTC_Hit"] == "YES")
            ctc_sl_exits = sum(1 for t in sym_trades if t["Exit_Reason"] == "CTC_SL")
            total_trades = len(pnls)
            win_rate = (wins / total_trades) * 100.0
            ctc_rate = (ctc_hits / total_trades) * 100.0
            total_return_pct = (np.prod([1 + p / 100.0 for p in pnls]) - 1) * 100.0
            overall_max_high = max(t["Max_High"] for t in sym_trades)

            summary.append({
                "Symbol": symbol,
                "Total_Trades": total_trades,
                "Wins": wins,
                "Losses": losses,
                "Win_Rate_Pct": round(win_rate, 2),
                "Compounded_Return_Pct": round(total_return_pct, 2),
                "Avg_Trade_Pct": round(float(np.mean(pnls)), 2),
                "CTC_Hits": ctc_hits,
                "CTC_Hit_Rate_Pct": round(ctc_rate, 2),
                "CTC_SL_Exits": ctc_sl_exits,
                "Overall_Max_High": round(overall_max_high, 2),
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
        overall_ctc = (trades_df["CTC_Hit"] == "YES").mean() * 100.0
        print(f"Overall Win Rate: {overall_win:.2f}%")
        print(f"Overall CTC Hit Rate: {overall_ctc:.2f}%")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python backtest_engine.py <supertrend_csv>")
        sys.exit(1)
    run_backtest(sys.argv[1])
