import type uPlot from 'uplot';
import { makeWindow, WINDOWS } from './dsp/windows.ts';
import type { WindowId, WindowParams } from './dsp/windows.ts';
import { addNoise, noiseFloorDb, synthTones, windowedSpectrum } from './dsp/signal.ts';
import type { Tone } from './dsp/signal.ts';
import { axis, ink, markerHook, mountPlot, windowColor, windowSeries, withAlpha } from './plots.ts';
import type { Marker } from './plots.ts';
import {
  binValue,
  byId,
  dbValue,
  FLOOR_DB,
  fmt,
  lineWidth,
  metricsFor,
  paramLabel,
  paramRows,
  PARAMS,
  plainValue,
  plotHeight,
  readNumber,
  readParams,
  windowLabel,
} from './ui.ts';

const L = {
  n: byId<HTMLSelectElement>('l-n'),
  fs: byId<HTMLInputElement>('l-fs'),
  f1: byId<HTMLInputElement>('l-f1'),
  f1Out: byId<HTMLOutputElement>('l-f1-out'),
  a1: byId<HTMLInputElement>('l-a1'),
  t2: byId<HTMLInputElement>('l-t2'),
  f2: byId<HTMLInputElement>('l-f2'),
  a2: byId<HTMLInputElement>('l-a2'),
  noise: byId<HTMLInputElement>('l-noise'),
  noiseDb: byId<HTMLInputElement>('l-noise-db'),
  win: byId<HTMLSelectElement>('l-win'),
  params: byId('l-params'),
  pad: byId<HTMLSelectElement>('l-pad'),
  ref: byId<HTMLInputElement>('l-ref'),
  tiles: byId('l-tiles'),
  spec: byId('p-spec'),
  time: byId('p-time'),
};
L.win.innerHTML = WINDOWS.map((w) => `<option value="${w.id}">${w.label}</option>`).join('');
L.params.innerHTML = paramRows('l');

let specPlot: uPlot | null = null;
let timePlot: uPlot | null = null;
let layout = '';
let markers: Marker[] = [];

/** Forget the plot layout, so the next render remounts the plots (e.g. in new theme colours). */
export function reset(): void {
  layout = '';
}

function tile(label: string, value: string, sub: string): string {
  return `<div class="tile"><p class="tile-label">${label}</p><p class="tile-value">${value}</p><p class="tile-sub">${sub}</p></div>`;
}

export function render(): void {
  const n = Number(L.n.value);
  const half = n / 2;
  const fs = readNumber(L.fs, 1000, 1e-6);
  L.f1.max = String(half - 1);
  const f1 = readNumber(L.f1, 10, 0, half - 1);
  const a1 = readNumber(L.a1, 0, -120, 20);
  const tone2 = L.t2.checked;
  L.f2.disabled = L.a2.disabled = !tone2;
  const f2 = readNumber(L.f2, 16, 0, half);
  const a2 = readNumber(L.a2, -60, -120, 20);
  const noise = L.noise.checked;
  L.noiseDb.disabled = !noise;
  const noiseDb = readNumber(L.noiseDb, -60, -160, 0);
  const win = L.win.value as WindowId;
  const params = readParams('l', (id) => id === win);
  const pad = Number(L.pad.value);
  L.f1Out.value = `${fmt(f1)} bins · ${fmt((f1 * fs) / n, 1)} Hz`;

  const tones: Tone[] = [{ bins: f1, levelDb: a1, phaseDeg: 0 }];
  if (tone2) tones.push({ bins: f2, levelDb: a2, phaseDeg: 0 });
  const clean = synthTones(n, tones);
  const x = noise ? addNoise(clean, noiseDb, n) : clean; // seed = N keeps the noise still while sliders move
  const w = makeWindow(win, n, params);
  const spec = windowedSpectrum(x, w, pad);
  const m = metricsFor(win, n, true, params);
  const showRef = L.ref.checked && win !== 'rect';
  const showDots = spec.pad > 1 && n <= 128;
  markers = [{ at: f1, label: 'f₁' }];
  if (tone2) markers.push({ at: f2, label: 'f₂' });
  if (noise && m) {
    markers.push({ at: noiseFloorDb(noiseDb, m.enbw, n), label: `expected noise floor · ENBW ${fmt(m.enbw)} bins`, axis: 'y' });
  }

  // Spectrum: selected window, optional rectangular reference, optional DFT-bin dots
  const specData: (Float64Array | (number | null)[])[] = [spec.bins, spec.db];
  const specSeries: uPlot.Series[] = [
    { label: 'Frequency', value: binValue },
    windowSeries(win, `${windowLabel(win)} window`, lineWidth(), { value: dbValue, dash: undefined }), // one window: no dash needed
  ];
  if (showRef) {
    specData.push(windowedSpectrum(x, makeWindow('rect', n), pad).db);
    specSeries.push({ label: 'Rectangular (reference)', stroke: withAlpha(windowColor('rect'), 0.5), width: 1.5, value: dbValue });
  }
  if (showDots) {
    // every pad-th point of the zero-padded spectrum is an actual N-point DFT bin
    specData.push(Array.from(spec.db, (v, k) => (k % spec.pad === 0 ? Math.max(v, FLOOR_DB) : null)));
    specSeries.push({
      label: 'DFT bins',
      stroke: windowColor(win),
      paths: () => null,
      points: { show: true, size: 8, width: 2, stroke: ink().surface, fill: windowColor(win) },
      value: dbValue,
    });
  }

  // Time domain: record, window envelope, windowed record
  const amp = tones.reduce((s, t) => s + 10 ** (t.levelDb / 20), 0);
  const timeData: uPlot.AlignedData = [
    Float64Array.from({ length: n }, (_, i) => i),
    x,
    Float64Array.from(w, (v) => amp * v),
    Float64Array.from(x, (v, i) => v * w[i]),
  ];

  const key = `${n}|${pad}|${win}|${showRef}|${showDots}`;
  if (key !== layout || !specPlot || !timePlot) {
    layout = key;
    const c = ink();
    specPlot = mountPlot(
      L.spec,
      {
        scales: { x: { time: false }, y: { range: [FLOOR_DB - 5, 10] } },
        axes: [axis('Frequency (DFT bins)'), axis('Magnitude (dB)', { size: 50 })],
        series: specSeries,
        cursor: { drag: { x: true, y: false } },
        hooks: { draw: [markerHook(() => markers)] },
      },
      specData as uPlot.AlignedData,
      plotHeight(0.34, 220, 380),
    );
    timePlot = mountPlot(
      L.time,
      {
        scales: {
          x: { time: false },
          y: {
            range: (_u, min, max) => {
              const a = Math.max(Math.abs(min), Math.abs(max), 1e-6) * 1.12;
              return [-a, a];
            },
          },
        },
        axes: [axis('Sample n'), axis('Amplitude', { size: 50 })],
        series: [
          { label: 'n', value: (_u, v) => (v == null ? '—' : String(v)) },
          { label: 'x[n]', stroke: c.axis, width: 1.5, value: plainValue, points: { show: false } },
          { label: 'A·w[n]', stroke: c.muted, width: 1.5, value: plainValue, points: { show: false } },
          windowSeries(win, 'x[n]·w[n]', lineWidth(), {
            dash: undefined,
            value: plainValue,
            points: { show: n <= 64, size: 6, width: 1, stroke: c.surface, fill: windowColor(win) },
          }),
        ],
      },
      timeData,
      plotHeight(0.2, 140, 260),
    );
  } else {
    // setData(…, false) keeps any drag-zoom but skips uPlot's redraw, so redraw explicitly
    specPlot.setData(specData as uPlot.AlignedData, false);
    specPlot.redraw();
    timePlot.setData(timeData, true);
  }

  // Read-outs: the strongest of the two DFT bins around f1 shows the scalloping loss
  const reading = Math.max(spec.db[Math.floor(f1) * spec.pad], spec.db[Math.min(half, Math.ceil(f1)) * spec.pad]);
  L.tiles.innerHTML = [
    tile('Tone 1', `${fmt(f1)} bins`, `${fmt((f1 * fs) / n, 1)} Hz · ${fmt(Math.abs(f1 - Math.round(f1)))} bin off the DFT grid`),
    tile('Strongest DFT bin', `${fmt(reading)} dB`, `true level ${fmt(a1, 1)} dB · error ${fmt(reading - a1)} dB`),
    tile('Main-lobe width', m ? `${fmt(m.nullToNull)} bins` : '—', m ? `null-to-null · −3 dB width ${fmt(m.bw3)} bins` : 'not available'),
    tile('Peak side lobe', m ? `${fmt(m.psl, 1)} dB` : '—', paramLabel(win, params)),
  ].join('');
}

export interface TwoTonePick {
  id: WindowId;
  params: WindowParams;
  n: number;
  levelDb: number;
  separation: number;
}

/** Sets up a weak tone `levelDb` below tone 1 and `separation` bins above it (from the Resolution tab). */
export function showTwoTone(pick: TwoTonePick): void {
  if (Array.from(L.n.options).some((o) => o.value === String(pick.n))) L.n.value = String(pick.n);
  L.win.value = pick.id;
  for (const p of PARAMS) byId<HTMLInputElement>(`l-${p.id}`).value = String(pick.params[p.key]);
  const half = Number(L.n.value) / 2;
  const f1 = Math.max(1, Math.min(readNumber(L.f1, 10, 1, half - 1), half - 3 - pick.separation));
  L.f1.value = String(f1);
  L.t2.checked = true;
  L.f2.value = String(Math.min(half - 1, Math.ceil((f1 + pick.separation + 0.5) * 4) / 4));
  L.a2.value = String(readNumber(L.a1, 0, -120, 20) - pick.levelDb);
  layout = '';
}
