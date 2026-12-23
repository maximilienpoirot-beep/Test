/** Analyse de formules brutes : masse molaire et bilan élémentaire des réactions. */
import type { ComponentSpec } from './schema';

const ATOMIC: Record<string, number> = {
  H: 1.008, He: 4.0026, Li: 6.94, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998, Na: 22.99, Mg: 24.305,
  Al: 26.982, Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, Ar: 39.948, K: 39.098, Ca: 40.078, Ti: 47.867, Cr: 51.996,
  Mn: 54.938, Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38, Br: 79.904, Ag: 107.868, I: 126.904, Pt: 195.084, Pb: 207.2,
};

/** « CH1.8O0.5N0.2 », « Ca(OH)2 » -> nombre d'atomes par élément, ou null si illisible. */
export function parseFormula(f: string): Record<string, number> | null {
  let i = 0;
  const readNum = () => {
    const m = /^\d+(?:\.\d+)?/.exec(f.slice(i));
    if (!m) return 1;
    i += m[0].length;
    return Number(m[0]);
  };
  const group = (depth: number): Record<string, number> | null => {
    const out: Record<string, number> = {};
    while (i < f.length) {
      if (f[i] === ')') return depth > 0 ? out : null;
      if (f[i] === '(') {
        i++;
        const inner = group(depth + 1);
        if (!inner || f[i] !== ')') return null;
        i++;
        const k = readNum();
        for (const e in inner) out[e] = (out[e] ?? 0) + inner[e] * k;
        continue;
      }
      const m = /^[A-Z][a-z]?/.exec(f.slice(i));
      if (!m || !(m[0] in ATOMIC)) return null;
      i += m[0].length;
      out[m[0]] = (out[m[0]] ?? 0) + readNum();
    }
    return depth === 0 ? out : null;
  };
  return f.length ? group(0) : null;
}

/** Masse molaire en kg/mol, ou null si la formule est illisible. */
export function molarMass(f: string): number | null {
  const a = parseFormula(f);
  return a && Object.entries(a).reduce((s, [e, k]) => s + ATOMIC[e] * k, 0) / 1000;
}

export interface BalanceCheck {
  /** Écart massique relatif |Σν·M| / Σ|réactifs| */
  massError: number;
  /** Écart par élément si toutes les formules sont lisibles */
  elements: Record<string, number> | null;
  ok: boolean;
}

export function checkStoichiometry(stoich: Record<string, number>, comps: ComponentSpec[]): BalanceCheck {
  const by = new Map(comps.map((c) => [c.id, c]));
  let net = 0, react = 0;
  let elements: Record<string, number> | null = {};
  for (const [id, nu] of Object.entries(stoich)) {
    const c = by.get(id);
    if (!c) continue;
    net += nu * c.M;
    if (nu < 0) react -= nu * c.M;
    const a = c.formula ? parseFormula(c.formula) : null;
    if (!a) elements = null;
    else if (elements) for (const e in a) elements[e] = (elements[e] ?? 0) + nu * a[e];
  }
  if (elements) for (const e in elements) if (Math.abs(elements[e]) < 1e-3) delete elements[e];
  const massError = react > 0 ? Math.abs(net) / react : 1;
  return { massError, elements, ok: massError < 1e-4 };
}
