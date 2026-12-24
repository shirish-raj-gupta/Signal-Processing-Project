import type uPlot from 'uplot';
import type { WindowId } from './dsp/windows.ts';
import { axis, markerHook, mountPlot, windowSeries } from './plots.ts';
import type { Marker } from './plots.ts';
import type { TwoTonePick } from './explorer.ts';
import {
  byId,
  checkedWindows,
  detectFor,
  fmt,
  lineWidth,
  paramLabel,
  paramRows,
  plotHeight,
  readNumber,
  readParams,
  swatch,
  windowChecks,
  windowLabel,
} from './ui.ts';

const R = {
  wins: byId('r-wins'),
  params: byId('r-params'),
  n: byId<HTMLSelectElement>('r-n'),
  dl: byId<HTMLInputElement>('r-dl'),
  dlOut: byId<HTMLOutputElement>('r-dl-out'),
  plot: byId('p-res'),
  table: byId<HTMLTableElement>('r-table'),
  note: byId('r-note'),
  tryIt: byId<HTMLButtonElement>('r-try'),
};
R.wins.innerHTML = windowChecks(new Set<WindowId>(['rect', 'hann', 'hamming', 'blackmanHarris', 'kaiser', 'chebyshev']));
R.params.innerHTML = paramRows('r');

const LEVELS = Float64Array.from({ length: 121 }, (_, i) => i); // level differences 0 … 120 dB
let plot: uPlot | null = null;
let layout = '';
let markers: Marker[] = [];
let pick: TwoTonePick | null = null;

export function reset(): void {
  layout = '';
}

/** The window that resolves the current level difference at the smallest separation. */
export const bestPick = () => pick;

export function render(): void {
  const ids = checkedWindows(R.wins);
  const n = Number(R.n.value);
  const params = readParams('r', (id) => ids.includes(id));
  const dl = readNumber(R.dl, 60, 0, 120);
  R.dlOut.value = `${fmt(dl, 0)} dB`;
  markers = [{ at: dl, label: `ΔL = ${fmt(dl, 0)} dB` }];

  const curves = ids.map((id) => ({ id, separation: detectFor(id, n, params) }));
  const data = [
    LEVELS,
    ...curves.map(({ separation }) =>
      Array.from(LEVELS, (l) => {
        const s = separation ? separation(l) : Number.NaN;
        return Number.isFinite(s) ? s : null; // masked at every separation: a gap in the curve
      }),
    ),
  ] as uPlot.AlignedData;

  const key = `${ids.join(',')}|${n}`;
  if (key !== layout || !plot) {
    layout = key;
    plot = mountPlot(
      R.plot,
      {
        scales: { x: { time: false }, y: { distr: 3 } },
        axes: [axis('Weak tone below the strong one, ΔL (dB)'), axis('Separation (bins)', { size: 50 })],
        series: [
          { label: 'ΔL', value: (_u, v) => (v == null ? '—' : `${fmt(v, 0)} dB`) },
          ...curves.map(({ id }) =>
            windowSeries(id, windowLabel(id), lineWidth(), {
              // idx is null while the cursor is off the chart: nothing to report yet
              value: (_u, v, _s, idx) => (idx == null ? '—' : v == null ? 'masked' : `${fmt(v)} bins`),
            }),
          ),
        ],
        cursor: { drag: { x: true, y: false } },
        hooks: { draw: [markerHook(() => markers)] },
      },
      data,
      plotHeight(0.36, 220, 360),
    );
  } else {
    plot.setData(data, false);
    plot.redraw();
  }

  const rows = curves.map(({ id, separation }) => ({ id, s: separation ? separation(dl) : Number.NaN }));
  const finite = rows.filter((r) => Number.isFinite(r.s));
  const bestS = finite.length ? Math.min(...finite.map((r) => r.s)) : Number.NaN;
  const winner = finite.find((r) => r.s === bestS);
  pick = winner ? { id: winner.id, params, n, levelDb: dl, separation: winner.s } : null;
  R.tryIt.disabled = !pick;

  const body = rows.length
    ? rows
        .map(({ id, s }) => {
          const ok = Number.isFinite(s);
          const best = ok && s === bestS && finite.length > 1 ? ' class="best"' : '';
          return (
            `<tr><th scope="row">${swatch(id)}${paramLabel(id, params)}</th>` +
            `<td${best}>${ok ? fmt(s) : '—'}</td><td class="verdict">${ok ? `detectable ${fmt(s)} bins apart or more` : 'masked by leakage at any separation'}</td></tr>`
          );
        })
        .join('')
    : '<tr><td class="empty" colspan="3">Select at least one window.</td></tr>';
  R.table.innerHTML =
    '<caption class="sr-only">Smallest detectable separation for the selected windows</caption>' +
    '<thead><tr><th scope="col">Window</th><th scope="col">Smallest separation <span class="unit">(bins)</span></th>' +
    `<th scope="col">At ΔL = ${fmt(dl, 0)} dB</th></tr></thead><tbody>${body}</tbody>`;
  R.note.textContent = `N = ${n} · a tone ${fmt(dl, 0)} dB weaker than its neighbour`;
}
