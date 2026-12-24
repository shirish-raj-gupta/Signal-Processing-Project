import type uPlot from 'uplot';
import { DEFAULT_PARAMS, makeWindow, WINDOWS } from './dsp/windows.ts';
import type { WindowId, WindowParams } from './dsp/windows.ts';
import { detectability, sideLobeRollOff, windowMetrics } from './dsp/metrics.ts';
import { isDashed } from './plots.ts';

// ---------------------------------------------------------------- DOM and formatting

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} is missing from index.html`);
  return el as T;
}

export const windowLabel = (id: WindowId) => WINDOWS.find((w) => w.id === id)?.label ?? id;

/** Fixed-point with a true minus sign; never prints "−0.00". */
export function fmt(v: number, digits = 2): string {
  const s = v.toFixed(digits);
  return (/^-0\.?0*$/.test(s) ? s.slice(1) : s).replace('-', '−');
}

/** Number from an input field, or `fallback` when empty/invalid, clamped to [lo, hi]. */
export function readNumber(el: HTMLInputElement, fallback: number, lo = -Infinity, hi = Infinity): number {
  const v = el.valueAsNumber;
  return Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : fallback));
}

/** Coalesce bursts of input events (slider drags) into one call per animation frame. */
export function perFrame(fn: () => void): () => void {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fn();
    });
  };
}

/** Bottom of the dB plots. DFT dots below it (exact nulls) are pinned here so they stay visible. */
export const FLOOR_DB = -140;
export const dbValue = (_u: uPlot, v: number | null) =>
  v == null ? '—' : v <= FLOOR_DB ? `≤ ${fmt(FLOOR_DB, 0)} dB` : `${fmt(v, 1)} dB`;
export const binValue = (_u: uPlot, v: number | null) => (v == null ? '—' : `${fmt(v)} bins`);
export const plainValue = (_u: uPlot, v: number | null) => (v == null ? '—' : fmt(v, 3));
/** 2 px lines; thinner on phones, where dense side-lobe combs would otherwise fill solid. */
export const lineWidth = () => (window.matchMedia('(max-width: 640px)').matches ? 1.25 : 2);
export const plotHeight = (share: number, min: number, max: number) => () =>
  Math.round(Math.min(max, Math.max(min, window.innerHeight * share)));

// ---------------------------------------------------------------- window parameters

interface ParamSpec {
  win: WindowId;
  key: keyof WindowParams;
  id: string;
  label: string;
  symbol: string;
  min: number;
  max: number;
  step: number;
  digits: number;
}

/** One slider per parametric window; ids are `${prefix}-${id}`, e.g. l-beta, c-atten. */
export const PARAMS: readonly ParamSpec[] = [
  { win: 'kaiser', key: 'beta', id: 'beta', label: 'Kaiser β', symbol: 'β', min: 0, max: 14, step: 0.1, digits: 1 },
  { win: 'tukey', key: 'alpha', id: 'alpha', label: 'Tukey taper α', symbol: 'α', min: 0, max: 1, step: 0.01, digits: 2 },
  { win: 'gaussian', key: 'sigma', id: 'sigma', label: 'Gaussian σ (× half-length)', symbol: 'σ', min: 0.1, max: 1, step: 0.01, digits: 2 },
  { win: 'chebyshev', key: 'attenuation', id: 'atten', label: 'Chebyshev side lobes (dB)', symbol: '', min: 40, max: 150, step: 1, digits: 0 },
];

export function paramRows(prefix: string): string {
  return PARAMS.map(
    (p) =>
      `<label class="field" id="${prefix}-${p.id}-row" hidden><span class="field-row">${p.label} ` +
      `<output id="${prefix}-${p.id}-out" for="${prefix}-${p.id}"></output></span>` +
      `<input id="${prefix}-${p.id}" type="range" min="${p.min}" max="${p.max}" step="${p.step}" value="${DEFAULT_PARAMS[p.key]}" /></label>`,
  ).join('');
}

/** Reads a form's parameter sliders, updates their read-outs, and shows the rows `show` picks. */
export function readParams(prefix: string, show: (win: WindowId) => boolean): WindowParams {
  const params: WindowParams = { ...DEFAULT_PARAMS };
  for (const p of PARAMS) {
    params[p.key] = readNumber(byId<HTMLInputElement>(`${prefix}-${p.id}`), DEFAULT_PARAMS[p.key], p.min, p.max);
    byId<HTMLOutputElement>(`${prefix}-${p.id}-out`).value = fmt(params[p.key], p.digits);
    byId(`${prefix}-${p.id}-row`).hidden = !show(p.win);
  }
  return params;
}

/** "Kaiser, β = 8.6", "Dolph–Chebyshev, 100 dB", or just the name for fixed windows. */
export function paramLabel(id: WindowId, params: WindowParams): string {
  const spec = PARAMS.find((p) => p.win === id);
  if (!spec) return windowLabel(id);
  const v = fmt(params[spec.key], spec.digits);
  return spec.symbol ? `${windowLabel(id)}, ${spec.symbol} = ${v}` : `${windowLabel(id)}, ${v} dB`;
}

// ---------------------------------------------------------------- window lists

export const swatch = (id: WindowId) =>
  `<span class="swatch${isDashed(id) ? ' dashed' : ''}" style="--swatch: var(--w-${id})"></span>`;

export function windowChecks(on: ReadonlySet<WindowId>): string {
  return WINDOWS.map(
    (w) => `<label class="check"><input type="checkbox" value="${w.id}"${on.has(w.id) ? ' checked' : ''} />${swatch(w.id)}${w.label}</label>`,
  ).join('');
}

export const checkedWindows = (list: HTMLElement) =>
  Array.from(list.querySelectorAll<HTMLInputElement>('input:checked'), (el) => el.value as WindowId);

// ---------------------------------------------------------------- cached analysis

const cache = new Map<string, unknown>();

function cached<T>(key: string, make: () => T): T | null {
  if (!cache.has(key)) {
    try {
      cache.set(key, make());
    } catch (err) {
      console.warn(`Not available: ${key}`, err);
      cache.set(key, null);
    }
  }
  return (cache.get(key) as T | null) ?? null;
}

const paramKey = (id: WindowId, p: WindowParams) => {
  const spec = PARAMS.find((s) => s.win === id);
  return spec ? p[spec.key] : '';
};

export const metricsFor = (id: WindowId, n: number, periodic: boolean, p: WindowParams) =>
  cached(`m|${id}|${n}|${periodic}|${paramKey(id, p)}`, () => windowMetrics(makeWindow(id, n, { ...p, periodic })));

/** Roll-off is fitted from twice the first null to N/8, so it always uses a 1024-point window. */
export const rollOffFor = (id: WindowId, periodic: boolean, p: WindowParams) =>
  cached(`r|${id}|${periodic}|${paramKey(id, p)}`, () => sideLobeRollOff(makeWindow(id, 1024, { ...p, periodic })));

export const detectFor = (id: WindowId, n: number, p: WindowParams) =>
  cached(`d|${id}|${n}|${paramKey(id, p)}`, () => detectability(makeWindow(id, n, p)));

// ---------------------------------------------------------------- export

export function download(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** A table as CSV, with plain ASCII minus signs so spreadsheets read the numbers. */
export function tableCsv(table: HTMLTableElement): string {
  const cell = (c: HTMLTableCellElement) =>
    `"${(c.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/−/g, '-').replace(/"/g, '""')}"`;
  return Array.from(table.rows, (r) => Array.from(r.cells, cell).join(',')).join('\n');
}
