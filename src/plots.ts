import uPlot from 'uplot';
import type { WindowId } from './dsp/windows.ts';

/**
 * Past the eight palette slots a window reuses a related window's hue (Tukey→Hann,
 * Gaussian→Hamming, Nuttall→Blackman–Harris, Chebyshev→Kaiser) and is drawn dashed:
 * composite encoding instead of a ninth hue.
 */
const DASHED: ReadonlySet<WindowId> = new Set<WindowId>(['tukey', 'gaussian', 'nuttall', 'chebyshev']);
export const isDashed = (id: WindowId) => DASHED.has(id);

/** A theme token from src/style.css, read when a chart is mounted so dark mode re-tones it. */
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const windowColor = (id: WindowId) => token(`--w-${id}`);
export const ink = () => ({
  secondary: token('--ink-2'),
  muted: token('--muted'),
  grid: token('--grid'),
  axis: token('--axis'),
  surface: token('--surface'),
});

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export function withAlpha(hex: string, alpha: number): string {
  return hex + Math.round(alpha * 255).toString(16).padStart(2, '0');
}

/** A line in a window's colour, dashed for the composite-encoded windows. */
export function windowSeries(id: WindowId, label: string, width: number, extra: uPlot.Series = {}): uPlot.Series {
  return { label, stroke: windowColor(id), width, ...(isDashed(id) ? { dash: [7, 4] } : {}), ...extra };
}

/** Recessive axis: hairline grid one shade off the surface, secondary-ink labels. */
export function axis(label: string, extra: uPlot.Axis = {}): uPlot.Axis {
  const c = ink();
  return {
    label,
    stroke: c.secondary,
    font: `11px ${FONT}`,
    labelFont: `500 12px ${FONT}`,
    labelSize: 18,
    grid: { stroke: c.grid, width: 1 },
    ticks: { stroke: c.axis, width: 1, size: 4 },
    ...extra,
  };
}

export interface Marker {
  at: number;
  label: string;
  /** 'x' (default): vertical line at a frequency. 'y': horizontal dashed line at a level. */
  axis?: 'x' | 'y';
}

/** Draw hook for annotation lines: tone frequencies (vertical) and expected levels (horizontal). */
export function markerHook(get: () => readonly Marker[]) {
  return (u: uPlot) => {
    const { ctx, bbox } = u;
    const px = uPlot.pxRatio;
    const c = ink();
    ctx.save();
    ctx.strokeStyle = c.muted;
    ctx.fillStyle = c.secondary;
    ctx.lineWidth = px;
    ctx.font = `${11 * px}px ${FONT}`;
    for (const m of get()) {
      ctx.beginPath();
      if (m.axis === 'y') {
        const y = Math.round(u.valToPos(m.at, 'y', true)) + 0.5;
        if (y < bbox.top || y > bbox.top + bbox.height) continue;
        ctx.setLineDash([4 * px, 4 * px]); // a level to compare against, not data
        ctx.moveTo(bbox.left, y);
        ctx.lineTo(bbox.left + bbox.width, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.textAlign = 'right';
        ctx.fillText(m.label, bbox.left + bbox.width - 6 * px, y - 5 * px);
        ctx.textAlign = 'left';
      } else {
        const x = Math.round(u.valToPos(m.at, 'x', true)) + 0.5;
        if (x < bbox.left || x > bbox.left + bbox.width) continue;
        ctx.moveTo(x, bbox.top);
        ctx.lineTo(x, bbox.top + bbox.height);
        ctx.stroke();
        ctx.fillText(m.label, x + 4 * px, bbox.top + 13 * px);
      }
    }
    ctx.restore();
  };
}

const disposers = new WeakMap<HTMLElement, () => void>();

/**
 * Mount a uPlot in `el`, replacing any plot already there. Width tracks the container;
 * height comes from `height()` so it can follow the viewport.
 */
export function mountPlot(
  el: HTMLElement,
  opts: Omit<uPlot.Options, 'width' | 'height'>,
  data: uPlot.AlignedData,
  height: () => number,
): uPlot {
  disposers.get(el)?.();
  const u = new uPlot({ ...opts, width: el.clientWidth || 640, height: height() }, data, el);
  let lastWidth = el.clientWidth;
  const resize = () => {
    lastWidth = el.clientWidth;
    if (lastWidth > 0) u.setSize({ width: lastWidth, height: height() });
  };
  // Width changes only: setSize changes the container's height, which must not re-trigger.
  const ro = new ResizeObserver(() => {
    if (el.clientWidth !== lastWidth) resize();
  });
  ro.observe(el);
  window.addEventListener('resize', resize);
  disposers.set(el, () => {
    ro.disconnect();
    window.removeEventListener('resize', resize);
    u.destroy();
  });
  return u;
}

/** The chart in `el` as a PNG on the theme's surface colour (uPlot's canvas is transparent). */
export function plotPng(el: HTMLElement): Promise<Blob | null> {
  const src = el.querySelector('canvas');
  const out = document.createElement('canvas');
  const ctx = out.getContext('2d');
  if (!src || !ctx) return Promise.resolve(null);
  out.width = src.width;
  out.height = src.height;
  ctx.fillStyle = ink().surface;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(src, 0, 0);
  return new Promise((resolve) => out.toBlob(resolve, 'image/png'));
}
