/** Contrat commun des opérations unitaires. */
import type { DiagnosticAlert, Dim, Metric, Params, ParamValue, Profile, StreamState, UnitResult, UnitType, UnitVisual } from '../schema';
import type { CompiledReaction } from '../kinetics';
import type { Thermo } from '../thermo';

export type Category = 'Réaction' | 'Échange' | 'Séparation' | 'Boucles & Utilitaires';

export interface PortSpec { id: string; label: string; dir: 'in' | 'out'; required?: boolean }

export type ParamSpec = { key: string; label: string; help?: string; when?: (p: Params) => boolean } & (
  | { kind: 'number'; dim: Dim; default: number; min?: number; max?: number }
  | { kind: 'select'; default: string; options: { value: string; label: string }[] }
  | { kind: 'bool'; default: boolean }
  | { kind: 'composition'; default: Record<string, number> }
  | { kind: 'reactions'; default: string[] }
);

export interface UnitContext { th: Thermo; rx: CompiledReaction[] }
export type Inlets = Record<string, StreamState>;

/** Modèle dynamique : EDO sur l'état interne de l'équipement. */
export interface DynamicModel {
  /** Vrai si le modèle s'applique (sinon : quasi-stationnaire) */
  applies: (inp: Inlets, p: Params, ctx: UnitContext) => boolean;
  /** cold : démarrage à froid ; sinon proche du régime permanent `ss` */
  init: (inp: Inlets, p: Params, ctx: UnitContext, ss: UnitResult | null, cold: boolean) => number[];
  deriv: (t: number, y: number[], inp: Inlets, p: Params, ctx: UnitContext) => number[];
  output: (t: number, y: number[], inp: Inlets, p: Params, ctx: UnitContext) => UnitResult;
  atol: (y: number[], p: Params, ctx: UnitContext) => number[];
  /** Ajout d'une impulsion de n moles du composé i à l'entrée */
  inject?: (y: number[], i: number, n: number, ctx: UnitContext) => number[];
  stiff?: boolean;
  /** Durée naturelle de l'opération (s) */
  horizon: (inp: Inlets, p: Params, ctx: UnitContext) => number;
}

/** Réseau de compartiments pour la DTS : volumes en série + court-circuit. */
export interface RtdNetwork { volumes: number[]; Q: number; bypass: number; Vtotal: number }

export interface UnitModel {
  type: UnitType;
  label: string;
  category: Category;
  description: string;
  ports: PortSpec[];
  params: ParamSpec[];
  assumptions: string[];
  solve: (inp: Inlets, p: Params, ctx: UnitContext) => UnitResult;
  dynamic?: DynamicModel;
  rtd?: (inp: Inlets, p: Params, ctx: UnitContext, res: UnitResult) => RtdNetwork | null;
}

export const PIN: PortSpec = { id: 'in', label: 'Entrée', dir: 'in', required: true };
export const POUT: PortSpec = { id: 'out', label: 'Sortie', dir: 'out' };

/* --- Lecture typée des paramètres --- */
export const numP = (p: Params, k: string, d = 0): number => (typeof p[k] === 'number' ? (p[k] as number) : d);
export const strP = (p: Params, k: string, d = ''): string => (typeof p[k] === 'string' ? (p[k] as string) : d);
export const boolP = (p: Params, k: string, d = false): boolean => (typeof p[k] === 'boolean' ? (p[k] as boolean) : d);
export const recP = (p: Params, k: string): Record<string, number> => {
  const v = p[k];
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
};

export function defaults(m: UnitModel): Params {
  const out: Params = {};
  for (const s of m.params) out[s.key] = structuredClone(s.default) as ParamValue;
  return out;
}

export const N = (key: string, label: string, dim: Dim, def: number, min?: number, max?: number, help?: string): ParamSpec =>
  ({ key, label, kind: 'number', dim, default: def, min, max, help });
export const S = (key: string, label: string, def: string, options: [string, string][]): ParamSpec =>
  ({ key, label, kind: 'select', default: def, options: options.map(([value, l]) => ({ value, label: l })) });
export const RX: ParamSpec = { key: 'reactions', label: 'Réactions actives', kind: 'reactions', default: ['*'], help: 'Toutes par défaut' };
export const when = (spec: ParamSpec, cond: (p: Params) => boolean): ParamSpec => ({ ...spec, when: cond });

/** Réactions sélectionnées pour l'équipement (« * » = toutes) */
export function activeReactions(p: Params, ctx: UnitContext): CompiledReaction[] {
  const sel = Array.isArray(p.reactions) ? p.reactions : ['*'];
  return sel.includes('*') ? ctx.rx : ctx.rx.filter((r) => sel.includes(r.spec.id));
}

export const M = (key: string, label: string, value: number, dim: Dim): Metric => ({ key, label, value, dim });
/** Les nombres des messages sont écrits à la française */
export const alert = (level: DiagnosticAlert['level'], code: string, message: string): DiagnosticAlert => ({ level, code, message: message.replace(/(\d)\.(\d)/g, '$1,$2') });
export const profile = (key: string, title: string, x: [string, Dim, number[]], y: [string, Dim], series: Profile['series']): Profile =>
  ({ key, title, xLabel: x[0], xDim: x[1], x: x[2], yLabel: y[0], yDim: y[1], series });

export function result(outlets: Record<string, StreamState>, over: Partial<UnitResult> & { visual?: UnitVisual } = {}): UnitResult {
  const T = Object.values(outlets).filter((s) => s.m > 0).map((s) => s.T);
  return { outlets, Q: 0, W: 0, Qr: 0, metrics: [], profiles: [], alerts: [], visual: { T: T.length ? T : [298.15] }, ...over };
}

export const G = 9.80665;

/** Fraction k d'un courant, à composition et état inchangés */
export const scale = (s: StreamState, k: number): StreamState => ({
  ...s, n: s.n.map((v) => v * k), nL: s.nL.map((v) => v * k), nV: s.nV.map((v) => v * k), H: s.H * k, m: s.m * k, QL: s.QL * k, QV: s.QV * k,
});

/** Conversion d'un réactif entre deux courants */
export const conversion = (a: StreamState, b: StreamState, i: number) => (a.n[i] > 0 ? (a.n[i] - b.n[i]) / a.n[i] : 0);

/** Réactif limitant : plus petit n_i/|ν_i| parmi les réactifs réellement alimentés */
export function limitingReactant(n: number[], rx: CompiledReaction[]): number {
  let best = -1, q = Infinity;
  // En polymérisation, la conversion suivie est celle du monomère, pas celle de l'amorceur
  const poly = rx.filter((r) => r.spec.kinetics.type === 'polymerisation');
  for (const r of poly.length ? poly : rx) for (let i = 0; i < n.length; i++) if (r.nu[i] < 0 && n[i] > 0 && n[i] / -r.nu[i] < q) { q = n[i] / -r.nu[i]; best = i; }
  return best;
}
