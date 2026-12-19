export type Exchange = 'NSE' | 'BSE';
export type Timeframe = '1m'|'3m'|'5m'|'15m'|'30m'|'1h'|'4h'|'1d'|'1w'|'1M';
export const TIMEFRAMES: Timeframe[] = ['1m','3m','5m','15m','30m','1h','4h','1d','1w','1M'];
export const TF_LABEL: Record<Timeframe,string> = {'1m':'1 min','3m':'3 min','5m':'5 min','15m':'15 min','30m':'30 min','1h':'1 hour','4h':'4 hour','1d':'Daily','1w':'Weekly','1M':'Monthly'};
/** t is IST: "YYYY-MM-DD" (daily and above) or "YYYY-MM-DD HH:mm" (intraday). v is NaN when volume is missing. */
export interface Candle { t: string; o: number; h: number; l: number; c: number; v: number; provisional?: boolean }
export interface Dataset {
  id: string; symbol: string; exchange: Exchange; base: Timeframe;
  candles: Candle[]; source: string; kind: 'imported'|'historical'|'delayed/live'; updatedAt: string;
  /** Angel One instrument token, when downloaded from Angel One. */
  token?: string;
}
export type DatasetMeta = Omit<Dataset, 'candles'> & { count: number; first: string; last: string };
export type Color = 'green'|'red'|'any';
export type Field = 'o'|'h'|'l'|'c'|'v'|'body'|'range'|'upper'|'lower';
export type Condition =
  | { type: 'breakHigh'|'breakLow'|'closeAbove'|'closeBelow'; ref: number }
  | { type: 'bodyPct'; op: '>='|'<='; value: number }
  | { type: 'upperWick'|'lowerWick'; op: '>='|'<='; times: number }
  | { type: 'change'; op: '>='|'<='; value: number }
  | { type: 'volume'; op: '>'|'<'; vs: 'prev'|'avg'; n: number; times: number }
  | { type: 'rsi'; op: '>='|'<='; value: number; n: number }
  | { type: 'ma'; kind: 'sma'|'ema'; n: number; op: '>'|'<' }
  | { type: 'compare'; left: Field; leftAgo: number; op: '>'|'>='|'<'|'<='; right: Field|'number'; rightAgo: number; mult: number };
export interface Leg { count: number; color: Color; conditions: Condition[] }
export interface Trend { dir: 'up'|'down'; lookback: number; minPct: number }
/** setup = consecutive candles; confirm = optional next candle. "ref" counts candles back from the candle being tested (1 = previous). */
export interface Pattern { trend: Trend|null; setup: Leg[]; confirm: Leg|null; exactRun: boolean }
export interface Settings { horizon: number; sidewaysPct: number; overlap: 'all'|'skip' }
export interface Query { symbol: string; exchange: Exchange; timeframe: Timeframe; years: number|null; pattern: Pattern|null; settings: Settings; showFailed: boolean }
export const defaultQuery = (): Query => ({ symbol: '', exchange: 'NSE', timeframe: '1d', years: null, pattern: null, settings: { horizon: 5, sidewaysPct: 0.5, overlap: 'all' }, showFailed: false });
export interface Msg {
  id: string; role: 'user'|'ai'; kind: 'text'|'stock'|'rules'|'result'|'import'|'help';
  text?: string; query?: Query; notes?: string[]; warnings?: string[]; askAI?: string; ran?: boolean;
}
export interface Chat { id: string; title: string; updatedAt: number; context: Query; messages: Msg[]; hasRun: boolean }
export interface AppSettings { theme: 'system'|'dark'|'light'; horizon: number; sidewaysPct: number; overlap: 'all'|'skip'; animations: boolean }
export const defaultSettings: AppSettings = { theme: 'dark', horizon: 5, sidewaysPct: 0.5, overlap: 'all', animations: true };
