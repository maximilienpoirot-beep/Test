/** Mise en forme des résultats du solveur pour le copilote : aucune valeur n'est calculée ici, sauf des écarts. */
import type { DiagnosticAlert, Dim, Flowsheet, Profile, SimulationResult, StreamState } from '../engine/schema';
import { hudRows, levelOf } from '../ui/status';
import { fmt, show, showDuration } from '../ui/units';
import { fullParams } from '../engine/flowsheet';

/** Ligne de la carte affichée sous la réponse */
export interface Row { label: string; value?: string; before?: string; after?: string }
export const nameOf = (fs: Flowsheet, id: string | undefined) => fs.nodes.find((n) => n.id === id)?.name ?? id ?? 'Procédé';
export const alertKey = (a: DiagnosticAlert) => `${a.nodeId ?? ''}:${a.code}`;
export const alertText = (fs: Flowsheet, a: DiagnosticAlert) => ({ niveau: a.level, code: a.code, equipement: a.nodeId && nameOf(fs, a.nodeId), message: a.message });

export function streamInfo(fs: Flowsheet, r: SimulationResult, s: StreamState) {
  const n = s.n.reduce((a, b) => a + b, 0);
  return {
    temperature: show(s.T, 'temperature'), pression: show(s.P, 'pression'), debitMolaire: show(n, 'debitMol'), debitMassique: show(s.m, 'debitMasse'), debitVolumique: show(s.QL + s.QV, 'debitVol'), fractionVapeur: show(s.beta, 'fraction'),
    composition: Object.fromEntries(r.compIds.map((id, i) => [fs.compounds.find((c) => c.id === id)?.name ?? id, n > 0 ? s.n[i] / n : 0] as const).filter(([, x]) => x > 1e-9).map(([k, x]) => [k, show(x, 'fraction')])),
  };
}
/** Résumé d'un profil interne : extrémités et extremums, avec leur position */
export function profileInfo(p: Profile) {
  return { titre: p.title, series: p.series.map((s) => { const hi = s.y.indexOf(Math.max(...s.y)), lo = s.y.indexOf(Math.min(...s.y)), at = (i: number) => `${show(s.y[i], p.yDim)} à ${p.xLabel.toLowerCase()} ${show(p.x[i], p.xDim)}`; return { nom: s.name, debut: show(s.y[0], p.yDim), fin: show(s.y[s.y.length - 1], p.yDim), max: at(hi), min: at(lo) }; }) };
}
const rank = { critique: 2, attention: 1, nominal: 0 } as const;
/** Équipements classés par contrainte : gravité des alertes, puis engorgement, puis marge thermique */
export function constrained(fs: Flowsheet, r: SimulationResult) {
  return fs.nodes.flatMap((n) => {
    const q = r.nodes[n.id];
    if (!q) return [];
    const rows = hudRows(q, fullParams(n)), m = rows.find((x) => x.label === 'Marge thermique'), level = levelOf(q);
    return q.visual.flood !== undefined || m || level !== 'nominal' ? [{ id: n.id, nom: n.name, etat: level, engorgement: q.visual.flood !== undefined ? show(q.visual.flood, 'fraction') : undefined, margeThermique: m && show(m.value, 'dT'), score: 10 * rank[level] + Math.max(q.visual.flood ?? 0, m ? 1 - m.value / 100 : 0) }] : [];
  }).sort((a, b) => b.score - a.score).slice(0, 5).map(({ score: _, ...x }) => x);
}
export function balance(r: SimulationResult) {
  return { ecartMatiere: fmt(r.balance.errM), ecartEnergie: fmt(r.balance.errH), converge: r.converged, iterations: r.iterations, residu: fmt(r.residual), regime: r.time !== undefined ? `dynamique, t = ${showDuration(r.time)}` : 'permanent' };
}
/** Importance d'un écart : relatif, sauf pour une température (rapportée à 50 K) et une fraction (en points) */
const weight = (a: number, b: number, d: Dim) => Math.abs(b - a) / (d === 'temperature' || d === 'dT' ? 50 : d === 'fraction' ? 1 : Math.max(Math.abs(a), Math.abs(b), 1e-30));

/** Grandeurs calculées qui changent entre deux résultats, l'équipement modifié d'abord. */
export function diff(fs: Flowsheet, a: SimulationResult, b: SimulationResult, focus: string[], limit = 8): Row[] {
  const list = fs.nodes.flatMap((n) => (b.nodes[n.id]?.metrics ?? []).flatMap((m) => {
    const o = a.nodes[n.id]?.metrics.find((x) => x.key === m.key);
    if (!o) return [];
    const w = weight(o.value, m.value, m.dim), before = show(o.value, m.dim), after = show(m.value, m.dim);
    return w > 1e-4 && before !== after ? [{ w: w + (focus.includes(n.id) ? 10 : 0), row: { label: `${n.name} · ${m.label}`, before, after } }] : [];
  }));
  return list.sort((x, y) => y.w - x.w).slice(0, limit).map((x) => x.row);
}
export function alertDiff(fs: Flowsheet, a: SimulationResult, b: SimulationResult) {
  const ka = new Set(a.alerts.map(alertKey)), kb = new Set(b.alerts.map(alertKey));
  return { newAlerts: b.alerts.filter((x) => x.level !== 'info' && !ka.has(alertKey(x))).map((x) => alertText(fs, x)), resolvedAlerts: a.alerts.filter((x) => x.level !== 'info' && !kb.has(alertKey(x))).map((x) => alertText(fs, x)) };
}
