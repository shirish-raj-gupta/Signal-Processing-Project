export type WindowId =
  | 'rect'
  | 'hann'
  | 'hamming'
  | 'blackman'
  | 'blackmanHarris'
  | 'flattop'
  | 'kaiser'
  | 'bartlett'
  | 'tukey'
  | 'gaussian'
  | 'nuttall'
  | 'chebyshev';

export interface WindowInfo {
  id: WindowId;
  label: string;
}

export const WINDOWS: readonly WindowInfo[] = [
  { id: 'rect', label: 'Rectangular' },
  { id: 'hann', label: 'Hann' },
  { id: 'hamming', label: 'Hamming' },
  { id: 'blackman', label: 'Blackman' },
  { id: 'blackmanHarris', label: 'Blackman–Harris' },
  { id: 'flattop', label: 'Flat-top' },
  { id: 'kaiser', label: 'Kaiser' },
  { id: 'bartlett', label: 'Bartlett' },
  { id: 'tukey', label: 'Tukey' },
  { id: 'gaussian', label: 'Gaussian' },
  { id: 'nuttall', label: 'Nuttall' },
  { id: 'chebyshev', label: 'Dolph–Chebyshev' },
];

type CosineSumId = 'rect' | 'hann' | 'hamming' | 'blackman' | 'blackmanHarris' | 'flattop' | 'nuttall';

/** Cosine-sum coefficients a_k for w[n] = Σ (−1)^k · a_k · cos(2πkn/D). Same values as SciPy. */
export const COSINE_SUM: Readonly<Record<CosineSumId, readonly number[]>> = {
  rect: [1],
  hann: [0.5, 0.5],
  hamming: [0.54, 0.46],
  blackman: [0.42, 0.5, 0.08],
  blackmanHarris: [0.35875, 0.48829, 0.14128, 0.01168],
  flattop: [0.21557895, 0.41663158, 0.277263158, 0.083578947, 0.006947368],
  nuttall: [0.355768, 0.487396, 0.144232, 0.012604],
};

/** Shape parameters of the parametric windows. */
export interface WindowParams {
  /** Kaiser β. */
  beta: number;
  /** Tukey taper fraction α: 0 is rectangular, 1 is Hann. */
  alpha: number;
  /** Gaussian standard deviation as a fraction of the half-length. */
  sigma: number;
  /** Dolph–Chebyshev side-lobe level below the main lobe, dB. */
  attenuation: number;
}

export const DEFAULT_PARAMS: Readonly<WindowParams> = { beta: 8.6, alpha: 0.5, sigma: 0.4, attenuation: 100 };

export interface WindowOptions extends Partial<WindowParams> {
  /**
   * Periodic ("DFT-even", D = N) definition for spectral analysis — the convention of
   * Harris (1978) and SciPy's get_window. Set false for the symmetric (D = N − 1) definition
   * used in FIR filter design. Default true.
   */
  periodic?: boolean;
}

export function makeWindow(id: WindowId, n: number, opts: WindowOptions = {}): Float64Array {
  if (!Number.isInteger(n) || n < 1) throw new Error(`Window length must be a positive integer (got ${n})`);
  if (n === 1) return Float64Array.of(1);
  const periodic = opts.periodic !== false;
  if (id === 'chebyshev') {
    // Periodic = the symmetric (N+1)-point window without its last sample, as for every window.
    return chebyshev(periodic ? n + 1 : n, opts.attenuation ?? DEFAULT_PARAMS.attenuation).slice(0, n);
  }
  const d = periodic ? n : n - 1;
  const shape = shapeOf(id, opts);
  return Float64Array.from({ length: n }, (_, i) => shape(i / d));
}

/** The window as a function of x = n/D on [0, 1]. */
function shapeOf(id: Exclude<WindowId, 'chebyshev'>, opts: WindowOptions): (x: number) => number {
  switch (id) {
    case 'kaiser': {
      const beta = opts.beta ?? DEFAULT_PARAMS.beta;
      const norm = besselI0(beta);
      return (x) => besselI0(beta * Math.sqrt(Math.max(0, 1 - (2 * x - 1) ** 2))) / norm;
    }
    case 'bartlett':
      return (x) => 1 - Math.abs(2 * x - 1);
    case 'tukey': {
      const alpha = opts.alpha ?? DEFAULT_PARAMS.alpha;
      return (x) => {
        const edge = Math.min(x, 1 - x);
        return edge < alpha / 2 ? 0.5 * (1 - Math.cos((2 * Math.PI * edge) / alpha)) : 1;
      };
    }
    case 'gaussian': {
      const sigma = opts.sigma ?? DEFAULT_PARAMS.sigma;
      return (x) => Math.exp(-0.5 * ((2 * x - 1) / sigma) ** 2);
    }
    default: {
      const a = COSINE_SUM[id];
      return (x) => a.reduce((s, ak, k) => s + (k % 2 ? -ak : ak) * Math.cos(2 * Math.PI * k * x), 0);
    }
  }
}

/**
 * Symmetric Dolph–Chebyshev window of length m: equiripple side lobes `attenuation` dB below the
 * main lobe. It is the inverse DFT of the Chebyshev polynomial T_(m−1) sampled around the unit
 * circle, built the same way as SciPy's chebwin.
 */
function chebyshev(m: number, attenuation: number): Float64Array {
  const order = m - 1;
  const x0 = Math.cosh(Math.acosh(10 ** (Math.abs(attenuation) / 20)) / order);
  const even = m % 2 === 0;
  const p = Array.from({ length: m }, (_, k) => {
    const x = x0 * Math.cos((Math.PI * k) / m);
    if (x > 1) return Math.cosh(order * Math.acosh(x));
    if (x < -1) return (even ? -1 : 1) * Math.cosh(order * Math.acosh(-x));
    return Math.cos(order * Math.acos(x));
  });
  // Real part of the DFT of p (with a half-sample shift when m is even), on one half only:
  // the window is symmetric. Direct sums, because m need not be a power of two.
  const half = Array.from({ length: even ? m / 2 + 1 : (m + 1) / 2 }, (_, j) => {
    let s = 0;
    for (let k = 0; k < m; k++) s += p[k] * Math.cos((Math.PI * k * (even ? 1 - 2 * j : -2 * j)) / m);
    return s;
  });
  const mirrored = half.slice(1).reverse();
  const w = even ? [...mirrored, ...half.slice(1)] : [...mirrored, ...half];
  const peak = Math.max(...w);
  return Float64Array.from(w, (v) => v / peak);
}

/** Modified Bessel function of the first kind, order 0: I₀(x) = Σ ((x/2)^k / k!)². */
export function besselI0(x: number): number {
  const q = (x * x) / 4;
  let term = 1;
  let sum = 1;
  for (let k = 1; k < 500 && term > sum * 1e-17; k++) {
    term *= q / (k * k);
    sum += term;
  }
  return sum;
}
