/** Palette et lecture d'état du mode hologramme. La couleur d'un équipement ne dépend que des alertes du solveur. */
import type { DiagnosticAlert, Dim, Metric, NodeResult, Params } from '../../engine/schema';

export const HOLO = { bg: '#040b16', fog: '#071426', cyan: '#00e5ff', amber: '#ff9100', red: '#ff2d55', ink: '#d8f6ff' } as const;
export type Level = 'nominal' | 'attention' | 'critique';
export const levelOf = (r: { alerts: DiagnosticAlert[] } | undefined): Level =>
  r?.alerts.some((a) => a.level === 'critique') ? 'critique' : r?.alerts.some((a) => a.level === 'attention') ? 'attention' : 'nominal';
export const COLOR: Record<Level, string> = { nominal: HOLO.cyan, attention: HOLO.amber, critique: HOLO.red };

export interface HudRow { label: string; value: number; dim: Dim; tone?: Level }
/** Conversion, efficacité, pureté… : première grandeur présente dans cet ordre */
const MAIN = ['X', 'eps', 'xD', 'eff', 'E', 'rec', 'beta', 'Q', 'Pe', 'Kv', 'p'];
const find = (m: Metric[], keys: string[]) => keys.map((k) => m.find((x) => x.key === k)).find((x) => x !== undefined);

/** Lignes du HUD : uniquement des valeurs lues dans le résultat, ou leur écart à une limite saisie. */
export function hudRows(r: NodeResult, p: Params): HudRow[] {
  const rows: HudRow[] = [], outs = Object.values(r.outlets).filter((s) => s.m > 0), out = outs[0], hot = find(r.metrics, ['Thot', 'T'])?.value ?? out?.T;
  const top = find(r.metrics, ['Ttop']), foot = find(r.metrics, ['Tbot']);
  if (top && foot) rows.push({ label: 'T tête', value: top.value, dim: 'temperature' }, { label: 'T pied', value: foot.value, dim: 'temperature' });
  else if (hot !== undefined) rows.push({ label: find(r.metrics, ['Thot']) ? 'T max' : 'T', value: hot, dim: 'temperature' });
  if (out) rows.push({ label: 'P sortie', value: out.P, dim: 'pression' });
  const main = find(r.metrics, MAIN);
  if (main) rows.push({ label: main.label, value: main.value, dim: main.dim });
  if (out) rows.push({ label: 'Débit', value: outs.reduce((a, s) => a + s.m, 0), dim: 'debitMasse' });
  if (typeof p.Tmax === 'number' && hot !== undefined) { const d = p.Tmax - hot; rows.push({ label: 'Marge thermique', value: d, dim: 'dT', tone: d <= 0 ? 'critique' : d < 10 ? 'attention' : 'nominal' }); }
  if (r.visual.flood !== undefined) rows.push({ label: 'Engorgement', value: r.visual.flood, dim: 'fraction', tone: r.visual.flood >= 1 ? 'critique' : r.visual.flood > 0.8 ? 'attention' : 'nominal' });
  return rows;
}
