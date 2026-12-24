import type uPlot from 'uplot';
import { makeWindow } from './dsp/windows.ts';
import type { WindowId, WindowParams } from './dsp/windows.ts';
import { toDb } from './dsp/signal.ts';
import { windowResponse } from './dsp/metrics.ts';
import type { WindowMetrics } from './dsp/metrics.ts';
import { axis, isDashed, mountPlot, windowSeries } from './plots.ts';
import {
  binValue,
  byId,
  checkedWindows,
  dbValue,
  FLOOR_DB,
  fmt,
  lineWidth,
  metricsFor,
  paramLabel,
  paramRows,
  plainValue,
  plotHeight,
  readParams,
  rollOffFor,
  swatch,
  windowChecks,
  windowLabel,
} from './ui.ts';

const C = {
  wins: byId('c-wins'),
  params: byId('c-params'),
  n: byId<HTMLSelectElement>('c-n'),
  range: byId<HTMLSelectElement>('c-range'),
  sym: byId<HTMLInputElement>('c-sym'),
  table: byId<HTMLTableElement>('c-table'),
  note: byId('c-note'),
  resp: byId('p-resp'),
  shape: byId('p-shape'),
  trade: byId<HTMLSelectElement>('c-trade'),
  scatter: byId('c-scatter'),
};
C.wins.innerHTML = windowChecks(new Set<WindowId>(['rect', 'hann', 'hamming', 'blackman', 'blackmanHarris']));
C.params.innerHTML = paramRows('c');

type Key = keyof WindowMetrics | 'rollOff';
interface Column {
  key: Key;
  head: string;
  unit: string;
  digits: number;
  best: 'min' | 'max';
}

const COLUMNS: Column[] = [
  { key: 'nullToNull', head: 'Main lobe, null-to-null', unit: 'bins', digits: 2, best: 'min' },
  { key: 'bw3', head: '−3 dB width', unit: 'bins', digits: 3, best: 'min' },
  { key: 'bw6', head: '−6 dB width', unit: 'bins', digits: 3, best: 'min' },
  { key: 'psl', head: 'Peak side lobe', unit: 'dB', digits: 1, best: 'min' },
  { key: 'coherentGain', head: 'Coherent gain', unit: '', digits: 3, best: 'max' },
  { key: 'enbw', head: 'ENBW', unit: 'bins', digits: 3, best: 'min' },
  { key: 'scallopLoss', head: 'Scalloping loss', unit: 'dB', digits: 2, best: 'min' },
  { key: 'wcpl', head: 'Worst-case proc. loss', unit: 'dB', digits: 2, best: 'min' },
  { key: 'rollOff', head: 'Side-lobe roll-off', unit: 'dB/oct', digits: 1, best: 'min' },
];

interface Row {
  id: WindowId;
  v: Record<Key, number> | null;
}

let respPlot: uPlot | null = null;
let shapePlot: uPlot | null = null;
let layout = '';

export function reset(): void {
  layout = '';
}

export function render(): void {
  const ids = checkedWindows(C.wins);
  const n = Number(C.n.value);
  const periodic = !C.sym.checked;
  const zoom = C.range.value === 'zoom';
  const params = readParams('c', (id) => ids.includes(id));

  const windows = ids.map((id) => ({ id, w: makeWindow(id, n, { ...params, periodic }) }));
  // Two-sided response on a grid of `os` points per bin (|W| is even for a real window)
  const os = Math.max(16, 4096 / n);
  const kMax = Math.round((zoom ? Math.min(8, n / 2) : n / 2) * os);
  const nu = Float64Array.from({ length: 2 * kMax + 1 }, (_, i) => (i - kMax) / os);
  const respData = [
    nu,
    ...windows.map(({ w }) => {
      const { mag } = windowResponse(w, os);
      return Float64Array.from(nu, (_, i) => toDb(mag[Math.abs(i - kMax)]));
    }),
  ] as uPlot.AlignedData;
  const shapeData = [Float64Array.from({ length: n }, (_, i) => i), ...windows.map((x) => x.w)] as uPlot.AlignedData;

  const key = `${ids.join(',')}|${n}|${zoom}|${periodic}`;
  if (key !== layout || !respPlot || !shapePlot) {
    layout = key;
    const lines = (value: uPlot.Series['value']): uPlot.Series[] =>
      windows.map(({ id }) => windowSeries(id, windowLabel(id), lineWidth(), { value }));
    respPlot = mountPlot(
      C.resp,
      {
        scales: { x: { time: false }, y: { range: [FLOOR_DB, 5] } },
        axes: [axis('Frequency ν (DFT bins)'), axis('Magnitude (dB)', { size: 50 })],
        series: [{ label: 'ν', value: binValue }, ...lines(dbValue)],
        cursor: { drag: { x: true, y: false } },
      },
      respData,
      plotHeight(0.36, 220, 360),
    );
    shapePlot = mountPlot(
      C.shape,
      {
        scales: { x: { time: false }, y: { range: [-0.1, 1.05] } },
        axes: [axis('Sample n'), axis('w[n]', { size: 44 })],
        series: [{ label: 'n', value: (_u, v) => (v == null ? '—' : String(v)) }, ...lines(plainValue)],
      },
      shapeData,
      plotHeight(0.36, 220, 360),
    );
  } else {
    respPlot.setData(respData, false);
    respPlot.redraw();
    shapePlot.setData(shapeData, false);
    shapePlot.redraw();
  }

  const rows: Row[] = ids.map((id) => {
    const m = metricsFor(id, n, periodic, params);
    return { id, v: m ? { ...m, rollOff: rollOffFor(id, periodic, params) ?? Number.NaN } : null };
  });
  renderTable(rows, n, periodic, params);
  renderScatter(rows, params);
}

function renderTable(rows: Row[], n: number, periodic: boolean, params: WindowParams): void {
  const best = new Map<Key, number>();
  for (const c of COLUMNS) {
    const vals = rows.flatMap((r) => (r.v && Number.isFinite(r.v[c.key]) ? [r.v[c.key]] : []));
    if (vals.length > 1) best.set(c.key, c.best === 'min' ? Math.min(...vals) : Math.max(...vals));
  }
  const head = COLUMNS.map((c) => `<th scope="col">${c.head}${c.unit ? ` <span class="unit">(${c.unit})</span>` : ''}</th>`).join('');
  const body = rows.length
    ? rows
        .map(({ id, v }) => {
          const cells = COLUMNS.map((c) => {
            const x = v?.[c.key];
            if (x === undefined || !Number.isFinite(x)) return '<td>—</td>';
            const b = best.get(c.key);
            return `<td${b !== undefined && Math.abs(x - b) < 1e-9 ? ' class="best"' : ''}>${fmt(x, c.digits)}</td>`;
          }).join('');
          return `<tr><th scope="row">${swatch(id)}${paramLabel(id, params)}</th>${cells}</tr>`;
        })
        .join('')
    : `<tr><td class="empty" colspan="${COLUMNS.length + 1}">Select at least one window.</td></tr>`;
  C.table.innerHTML =
    '<caption class="sr-only">Figures of merit for the selected windows</caption>' +
    `<thead><tr><th scope="col">Window</th>${head}</tr></thead><tbody>${body}</tbody>`;
  C.note.textContent =
    `N = ${n}, ${periodic ? 'periodic (DFT-even)' : 'symmetric'} definition · from the exact DTFT of each window · ` +
    'roll-off fitted at N = 1024 · best value per column highlighted';
}

const TRADES = {
  'psl-bw3': { x: 'bw3', y: 'psl', xLabel: '−3 dB main-lobe width (bins)', yLabel: 'Peak side-lobe level (dB)' },
  'enbw-sl': { x: 'enbw', y: 'scallopLoss', xLabel: 'Equivalent noise bandwidth (bins)', yLabel: 'Scalloping loss (dB)' },
} as const;

function renderScatter(rows: Row[], params: WindowParams): void {
  const t = TRADES[C.trade.value as keyof typeof TRADES] ?? TRADES['psl-bw3'];
  const pts = rows.flatMap((r) => (r.v ? [{ id: r.id, label: paramLabel(r.id, params), x: r.v[t.x], y: r.v[t.y] }] : []));
  C.scatter.innerHTML = scatterSvg(pts, t.xLabel, t.yLabel);
}

/** About five "nice" ticks (steps of 1, 2 or 5 × 10^k) between lo and hi. */
function ticks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 5 || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((s) => s * mag).find((s) => s >= raw) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

const tickText = (v: number) => String(Number(v.toFixed(2))).replace('-', '−');

/** Small SVG scatter with direct labels; colours come from the theme's window tokens. */
function scatterSvg(pts: { id: WindowId; label: string; x: number; y: number }[], xLabel: string, yLabel: string): string {
  if (!pts.length) return '<p class="empty">Select at least one window.</p>';
  const W = 640;
  const H = 320;
  const left = 58;
  const right = 24;
  const top = 16;
  const bottom = 44;
  const span = (vals: number[]) => {
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const pad = (hi - lo || Math.abs(hi) || 1) * 0.12;
    return [lo - pad, hi + pad];
  };
  const [x0, x1] = span(pts.map((p) => p.x));
  const [y0, y1] = span(pts.map((p) => p.y));
  const sx = (v: number) => left + ((v - x0) / (x1 - x0)) * (W - left - right);
  const sy = (v: number) => top + ((y1 - v) / (y1 - y0)) * (H - top - bottom);
  const grid = [
    ...ticks(x0, x1).map(
      (v) =>
        `<line class="grid" x1="${sx(v)}" x2="${sx(v)}" y1="${top}" y2="${H - bottom}"/>` +
        `<text class="tick" x="${sx(v)}" y="${H - bottom + 16}" text-anchor="middle">${tickText(v)}</text>`,
    ),
    ...ticks(y0, y1).map(
      (v) =>
        `<line class="grid" x1="${left}" x2="${W - right}" y1="${sy(v)}" y2="${sy(v)}"/>` +
        `<text class="tick" x="${left - 8}" y="${sy(v) + 4}" text-anchor="end">${tickText(v)}</text>`,
    ),
  ].join('');
  // Labels go beside their point; one that would overlap a label already placed moves down a line.
  const placed: { x0: number; x1: number; y: number }[] = [];
  const marks = [...pts]
    .sort((a, b) => sy(a.y) - sy(b.y))
    .map((p) => {
      const x = sx(p.x);
      const y = sy(p.y);
      const flip = x > W - 150;
      const width = p.label.length * 6.4;
      const x0 = flip ? x - 9 - width : x + 9;
      let ly = y + 4;
      while (placed.some((b) => Math.abs(b.y - ly) < 13 && b.x0 < x0 + width && x0 < b.x1)) ly += 13;
      placed.push({ x0, x1: x0 + width, y: ly });
      const mark = isDashed(p.id)
        ? `<rect x="${x - 5}" y="${y - 5}" width="10" height="10" transform="rotate(45 ${x} ${y})"/>`
        : `<circle cx="${x}" cy="${y}" r="5.5"/>`;
      return (
        `<g class="pt" style="--c: var(--w-${p.id})"><title>${p.label}: ${fmt(p.x, 3)}, ${fmt(p.y, 2)}</title>${mark}` +
        `<text x="${flip ? x - 9 : x + 9}" y="${ly}" text-anchor="${flip ? 'end' : 'start'}">${p.label}</text></g>`
      );
    })
    .join('');
  return (
    `<svg class="scatter" viewBox="0 0 ${W} ${H}" role="img" aria-label="${yLabel} against ${xLabel}">${grid}` +
    `<text class="axis-label" x="${(left + W - right) / 2}" y="${H - 6}" text-anchor="middle">${xLabel}</text>` +
    `<text class="axis-label" transform="translate(14 ${(top + H - bottom) / 2}) rotate(-90)" text-anchor="middle">${yLabel}</text>` +
    `${marks}</svg>`
  );
}
