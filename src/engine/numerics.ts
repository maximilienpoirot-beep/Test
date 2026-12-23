/** Méthodes numériques génériques : racines, systèmes linéaires, intégrateurs d'EDO. */

export type Deriv = (t: number, y: number[]) => number[];

/** Dichotomie accélérée (Illinois) sur un intervalle encadrant une racine. */
export function findRoot(f: (x: number) => number, a: number, b: number, xtol = 1e-10, maxIt = 200): number {
  let fa = f(a), fb = f(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (fa * fb > 0) return Math.abs(fa) < Math.abs(fb) ? a : b;
  let side = 0;
  for (let i = 0; i < maxIt; i++) {
    // Un pas de dichotomie sur trois garantit la réduction de l'encadrement
    const x = i % 3 === 2 ? 0.5 * (a + b) : (a * fb - b * fa) / (fb - fa);
    const fx = f(x);
    if (fx === 0 || Math.abs(b - a) < xtol * (1 + Math.abs(x))) return x;
    if (fx * fb > 0) { b = x; fb = fx; if (side === -1) fa /= 2; side = -1; }
    else { a = x; fa = fx; if (side === 1) fb /= 2; side = 1; }
  }
  return 0.5 * (a + b);
}

/** Résolution de A·x = b par Gauss avec pivot partiel (A et b sont modifiés). */
export function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(A[i][k]) > Math.abs(A[p][k])) p = i;
    if (p !== k) { [A[p], A[k]] = [A[k], A[p]]; [b[p], b[k]] = [b[k], b[p]]; }
    const piv = A[k][k] || 1e-300;
    for (let i = k + 1; i < n; i++) {
      const m = A[i][k] / piv;
      if (m === 0) continue;
      for (let j = k; j < n; j++) A[i][j] -= m * A[k][j];
      b[i] -= m * b[k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let j = i + 1; j < n; j++) s -= A[i][j] * x[j];
    x[i] = s / (A[i][i] || 1e-300);
  }
  return x;
}

/** Système tridiagonal (algorithme de Thomas) : a sous-diagonale, b diagonale, c sur-diagonale. */
export function solveTridiagonal(a: number[], b: number[], c: number[], d: number[]): number[] {
  const n = b.length, cp = new Array<number>(n), dp = new Array<number>(n);
  cp[0] = c[0] / b[0]; dp[0] = d[0] / b[0];
  for (let i = 1; i < n; i++) {
    const m = b[i] - a[i] * cp[i - 1];
    cp[i] = c[i] / m;
    dp[i] = (d[i] - a[i] * dp[i - 1]) / m;
  }
  for (let i = n - 2; i >= 0; i--) dp[i] -= cp[i] * dp[i + 1];
  return dp;
}

export interface OdeOptions {
  rtol?: number;
  /** Tolérance absolue par variable */
  atol?: number | number[];
  h0?: number;
  hMax?: number;
  maxSteps?: number;
  /** Méthode semi-implicite (Rosenbrock ROS2) pour les systèmes raides */
  stiff?: boolean;
  /** Appelé après chaque pas accepté */
  onStep?: (t: number, y: number[]) => void;
}
export interface OdeResult { y: number[]; t: number; steps: number; h: number; ok: boolean }

const axpy = (y: number[], h: number, k: number[]) => y.map((v, i) => v + h * k[i]);

function rk4Step(f: Deriv, t: number, y: number[], h: number, k1: number[]): number[] {
  const k2 = f(t + h / 2, axpy(y, h / 2, k1));
  const k3 = f(t + h / 2, axpy(y, h / 2, k2));
  const k4 = f(t + h, axpy(y, h, k3));
  return y.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
}

export function jacobian(f: (y: number[]) => number[], y: number[], f0: number[], scale: (i: number) => number): number[][] {
  const n = y.length, J = Array.from({ length: f0.length }, () => new Array<number>(n).fill(0));
  for (let j = 0; j < n; j++) {
    const d = 1e-7 * Math.max(Math.abs(y[j]), scale(j)), yp = y.slice();
    yp[j] += d;
    const fj = f(yp);
    for (let i = 0; i < f0.length; i++) J[i][j] = (fj[i] - f0[i]) / d;
  }
  return J;
}

/** Intégration de t0 à t1 : RK4 à pas adaptatif (doublement de pas) ou ROS2 semi-implicite. */
export function integrate(f: Deriv, y0: number[], t0: number, t1: number, opts: OdeOptions = {}): OdeResult {
  const { rtol = 1e-6, atol = 1e-9, maxSteps = 20000, stiff = false } = opts;
  const at = (i: number) => (typeof atol === 'number' ? atol : atol[i]);
  const span = t1 - t0, hMax = opts.hMax ?? span;
  let t = t0, y = y0.slice(), h = Math.min(opts.h0 ?? span / 50, hMax, span), steps = 0;
  const gamma = 1 - 1 / Math.SQRT2;
  const norm = (err: number[], a: number[], b: number[]) => {
    let m = 0;
    for (let i = 0; i < err.length; i++) m = Math.max(m, Math.abs(err[i]) / (at(i) + rtol * Math.max(Math.abs(a[i]), Math.abs(b[i]))));
    return Number.isFinite(m) ? m : 1e6;
  };
  let hNext = h;
  while (t < t1 - 1e-12 * Math.max(1, Math.abs(t1)) && steps < maxSteps) {
    h = Math.min(hNext, t1 - t, hMax);
    const k1 = f(t, y);
    let yNew: number[], e: number;
    if (stiff) {
      const J = jacobian((z) => f(t, z), y, k1, at);
      const mat = () => J.map((row, i) => row.map((v, j) => (i === j ? 1 : 0) - gamma * h * v));
      const a = solveLinear(mat(), k1.slice());
      const f2 = f(t + h, axpy(y, h, a));
      const b = solveLinear(mat(), f2.map((v, i) => v - 2 * a[i]));
      yNew = y.map((v, i) => v + h * (1.5 * a[i] + 0.5 * b[i]));
      e = norm(a.map((v, i) => 0.5 * h * (v + b[i])), y, yNew);
      hNext = h * Math.min(5, Math.max(0.2, 0.9 / Math.sqrt(e + 1e-12)));
    } else {
      const big = rk4Step(f, t, y, h, k1);
      const mid = rk4Step(f, t, y, h / 2, k1);
      const fine = rk4Step(f, t + h / 2, mid, h / 2, f(t + h / 2, mid));
      const d = fine.map((v, i) => (v - big[i]) / 15);
      e = norm(d, y, fine);
      yNew = fine.map((v, i) => v + d[i]);
      hNext = h * Math.min(4, Math.max(0.15, 0.9 * Math.pow(e + 1e-12, -0.2)));
    }
    steps++;
    if (e <= 1 || h < 1e-12 * span) { t += h; y = yNew; opts.onStep?.(t, y); }
  }
  return { y, t, steps, h: hNext, ok: steps < maxSteps };
}

/** Newton avec continuation pseudo-transitoire : trouve f(y) = 0 à partir de y0 en suivant dy/dt = f(y). */
export function steadyState(f: (y: number[]) => number[], y0: number[], scale: number[], dt0: number): { y: number[]; ok: boolean; res: number } {
  let y = y0.slice(), dt = dt0, r = f(y);
  const size = (v: number[]) => Math.max(...v.map((x, i) => Math.abs(x) / scale[i]));
  let res = size(r);
  for (let k = 0; k < 400; k++) {
    if (res * dt0 < 1e-13) break;
    const J = jacobian(f, y, r, (i) => scale[i] * 1e-3);
    const A = J.map((row, i) => row.map((v, j) => (i === j ? 1 / dt : 0) - v));
    const d = solveLinear(A, r.slice());
    let lam = 1;
    for (let i = 0; i < d.length; i++) if (d[i] < 0 && y[i] + d[i] < 0.02 * y[i]) lam = Math.min(lam, (0.98 * y[i]) / -d[i] || 1);
    const yn = y.map((v, i) => v + lam * d[i]), rn = f(yn), s = size(rn);
    if (!Number.isFinite(s)) { dt /= 10; continue; }
    y = yn; r = rn;
    dt = Math.min(1e14 * dt0, dt * Math.min(10, Math.max(0.5, (2 * res) / (s + 1e-300))));
    res = s;
  }
  return { y, ok: res * dt0 < 1e-8, res };
}

export const linspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
export const sum = (v: number[]) => { let s = 0; for (let i = 0; i < v.length; i++) s += v[i]; return s; };
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export function interp(x: number, xs: number[], ys: number[]): number {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1] || 1);
  return ys[ys.length - 1];
}
