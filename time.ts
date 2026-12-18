/** All market times are IST strings. */
export function nowIST(d: Date = new Date()): string {
  return new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 16).replace('T', ' ');
}
export const dayMs = 86400000;
export const toUTC = (date: string) => Date.parse(date.slice(0, 10) + 'T00:00:00Z');
export const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export function yearsBefore(date: string, years: number): string {
  const d = new Date(toUTC(date)); d.setUTCFullYear(d.getUTCFullYear() - years); return d.toISOString().slice(0, 10);
}
