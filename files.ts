import { dsvFormat } from 'd3-dsv';
import JSZip from 'jszip';

export interface Table { name: string; header: string[]; rows: unknown[][] }
export function parseCSV(text: string, name = 'file.csv'): Table {
  text = text.replace(/^\uFEFF/, '');
  const first = text.slice(0, text.indexOf('\n') + 1 || text.length);
  const delim = [',', ';', '\t', '|'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const all = dsvFormat(delim).parseRows(text).filter((r: string[]) => r.some((x: string) => x.trim() !== ''));
  return { name, header: (all[0] ?? []).map((h: string) => h.trim()), rows: all.slice(1) };
}
const unesc = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ({ amp:'&', lt:'<', gt:'>', quot:'"', apos:"'" } as Record<string,string>)[e.toLowerCase()]);
const texts = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unesc(m[1])).join('');
const colIndex = (ref: string) => [...ref.match(/^[A-Z]+/)![0]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
/** Minimal XLSX reader: values of the first worksheet (formulas use their saved result). */
export async function parseXLSX(data: ArrayBuffer|Uint8Array, name = 'file.xlsx'): Promise<Table> {
  const zip = await JSZip.loadAsync(data);
  const read = async (p: string) => (await zip.file(p)?.async('string')) ?? '';
  const wb = await read('xl/workbook.xml'), rels = await read('xl/_rels/workbook.xml.rels');
  if (!wb) throw new Error('Not a valid .xlsx file (old .xls is not supported; save it as .xlsx or CSV).');
  const rid = wb.match(/<sheet\s[^>]*r:id="([^"]+)"/)?.[1];
  const rel = [...rels.matchAll(/<Relationship\s[^>]*>/g)].map(m => m[0]).find(r => r.includes(`Id="${rid}"`));
  let target = rel?.match(/Target="([^"]+)"/)?.[1] ?? 'worksheets/sheet1.xml';
  target = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
  const sheet = await read(target);
  const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]));
  const date1904 = /date1904="(1|true)"/.test(wb);
  const rows: unknown[][] = [];
  for (const rm of sheet.matchAll(/<row[\s>][\s\S]*?<\/row>/g)) {
    const row: unknown[] = [];
    let next = 0;
    for (const cm of rm[0].matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1] ?? '', body = cm[2] ?? '';
      const ref = attrs.match(/\sr="([A-Z]+\d+)"/)?.[1];
      const i = ref ? colIndex(ref) : next;
      next = i + 1;
      const type = attrs.match(/\st="(\w+)"/)?.[1];
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      if (type === 's') row[i] = shared[+v!] ?? '';
      else if (type === 'inlineStr') row[i] = texts(body);
      else if (type === 'str') row[i] = unesc(v ?? '');
      else if (v !== undefined && type !== 'e') row[i] = +v;
    }
    if (row.some(x => x !== undefined && x !== '')) rows.push(Array.from(row, x => x ?? ''));
  }
  const header = (rows[0] ?? []).map(h => String(h).trim());
  // 1904 date system: shift numeric values in date-like columns to the 1900 system.
  if (date1904) header.forEach((h, i) => { if (/date|time/i.test(h)) rows.slice(1).forEach(r => { if (typeof r[i] === 'number') r[i] = (r[i] as number) + 1462; }); });
  return { name, header, rows: rows.slice(1) };
}
/** Accepts .csv, .txt, .xlsx and .zip (e.g. exchange bhavcopy zip). */
export async function readTables(name: string, data: ArrayBuffer): Promise<Table[]> {
  if (/\.xlsx$/i.test(name)) return [await parseXLSX(data, name)];
  if (/\.zip$/i.test(name)) {
    const zip = await JSZip.loadAsync(data), out: Table[] = [];
    for (const f of Object.values(zip.files) as any[]) if (!f.dir && /\.(csv|txt)$/i.test(f.name)) out.push(parseCSV(await f.async('string'), f.name));
    if (!out.length) throw new Error('No CSV file inside this zip.');
    return out;
  }
  if (/\.xls$/i.test(name)) throw new Error('Old .xls format is not supported. Save as .xlsx or CSV.');
  return [parseCSV(new TextDecoder().decode(data), name)];
}
