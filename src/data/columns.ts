export type ColKey = 'date'|'time'|'symbol'|'open'|'high'|'low'|'close'|'volume'|'series';
export type Mapping = Partial<Record<ColKey, number>>;
export const REQUIRED: ColKey[] = ['date','open','high','low','close'];
const ALIASES: Record<ColKey, string[]> = {
  date: ['date','traddt','timestamp','datetime','tradingdate','tradedate','bizdt','date1'],
  time: ['time'],
  symbol: ['symbol','tckrsymb','scripname','ticker','tradingsymbol','scname','securityid','stock'],
  open: ['open','openprice','opnpric','o'], high: ['high','highprice','hghpric','h'], low: ['low','lowprice','lwpric','l'],
  close: ['close','closeprice','clspric','c'], volume: ['volume','totaltradedquantity','tottrdqty','ttltradgvol','ttltrdqnty','noofshrs','totaltradedvolume','sharestraded','vol','v','nooftradedshares'],
  series: ['series','sctysrs'],
};
const norm = (h: string) => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');
export function detectColumns(header: string[]): Mapping {
  const m: Mapping = {};
  const h = header.map(norm);
  for (const key of Object.keys(ALIASES) as ColKey[]) for (const a of ALIASES[key]) { const i = h.indexOf(a); if (i >= 0 && m[key] === undefined) { m[key] = i; break; } }
  return m;
}
