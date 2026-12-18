export const pct = (v: number|null|undefined) => v === null || v === undefined || Number.isNaN(v) ? '–' : (v > 0 ? '+' : '') + v.toFixed(2) + '%';
export const share = (v: number) => Number.isNaN(v) ? '–' : v.toFixed(1) + '%';
export const cls = (v: number|null|undefined) => v === null || v === undefined || Number.isNaN(v) || v === 0 ? '' : v > 0 ? 'up' : 'down';
export function saveFile(name: string, data: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data); a.download = name.replace(/[^\w.-]+/g, '_');
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export const csvBlob = (text: string) => new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' });
