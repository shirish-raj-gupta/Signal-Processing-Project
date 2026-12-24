// Export the engine's window metrics, roll-off and two-tone detectability for the report and
// the SciPy cross-check. Run with `npm run metrics` (Node's built-in TypeScript type stripping).
import { mkdirSync, writeFileSync } from 'node:fs';
import { DEFAULT_PARAMS, makeWindow, WINDOWS } from '../src/dsp/windows.ts';
import { detectability, sideLobeRollOff, windowMetrics } from '../src/dsp/metrics.ts';

const N = 256; // large enough for figures of merit to sit at their asymptotic (large-N) values
const ROLL_OFF_N = 1024; // roll-off is fitted from 2·(first null) to N/8, so it needs a longer window
const LEVELS = Array.from({ length: 61 }, (_, i) => 2 * i); // level differences 0 … 120 dB
const OUT = 'report/data/app_metrics.json';

const windows = WINDOWS.map(({ id, label }) => {
  const w = makeWindow(id, N);
  const separation = detectability(w);
  return {
    id,
    label,
    ...windowMetrics(w),
    rollOff: sideLobeRollOff(makeWindow(id, ROLL_OFF_N)),
    separation: LEVELS.map(separation), // Infinity ("masked") is written as null
  };
});

const kaiserSweep = Array.from({ length: 29 }, (_, i) => {
  const beta = i * 0.5;
  const m = windowMetrics(makeWindow('kaiser', N, { beta }));
  return { beta, nullToNull: m.nullToNull, bw3: m.bw3, psl: m.psl, enbw: m.enbw, scallopLoss: m.scallopLoss };
});

mkdirSync('report/data', { recursive: true });
const data = { N, rollOffN: ROLL_OFF_N, periodic: true, params: DEFAULT_PARAMS, levels: LEVELS, windows, kaiserSweep };
writeFileSync(OUT, `${JSON.stringify(data, null, 2)}\n`);
console.log(`Wrote ${OUT}: ${windows.length} windows, ${kaiserSweep.length} Kaiser β values, N = ${N}`);
