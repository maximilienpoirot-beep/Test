/** Outils d'étude du copilote : ils calculent sur des copies et préparent la fenêtre « Étudier », sans rien modifier dans le procédé. */
import type { Flowsheet } from '../engine/schema';
import { useApp } from '../store';
import { engine } from '../store/engine';
import { signature, useStudy } from '../store/study';
import { outputs, read, usable, type Output } from '../study/outputs';
import { isWhole, valueOf, variables, type Target } from '../study/params';
import { defaultRange, grid, seek, sweep, zones, type Range } from '../study/sweep';
import { parseSi, show, unitOf } from '../ui/units';
import { score } from './match';
import { findNode, ToolError } from './params';
import type { Row } from './report';
import type { ToolInput } from './toolSchemas';
import type { Outcome } from './tools';

type Ask = { unitId: string; paramKey: string; min?: number; max?: number; rangeUnit?: string };
const solve = (fs: Flowsheet) => engine.solveScenario(fs);
const names = (l: string[]) => [...new Set(l)].slice(0, 8).join(', ');

function setting(fs: Flowsheet, i: Ask, wide: boolean) {
  const node = findNode(fs, i.unitId), list = variables(fs, node), t = list.find((x) => x.key === i.paramKey);
  if (!t) throw new ToolError(`« ${node.name} » n'a pas de réglage variable « ${i.paramKey} ». Disponibles : ${list.map((x) => `${x.key} (${x.label})`).join(', ') || 'aucun'}.`);
  const now = valueOf(node, t), d = defaultRange(t, now, wide), bound = (v: number | undefined, other: number) => {
    if (v === undefined) return other;
    const si = parseSi(v, i.rangeUnit, t.dim);
    if (si === null) throw new ToolError(`L'unité « ${i.rangeUnit} » ne convient pas à « ${t.label} ».`);
    if (si < (t.min ?? -Infinity) || si > (t.max ?? Infinity)) throw new ToolError(`${t.label} : ${show(si, t.dim)} est hors des bornes (${show(t.min ?? NaN, t.dim)} à ${show(t.max ?? NaN, t.dim)}).`);
    return isWhole(t) ? Math.round(si) : si;
  };
  const range: Range = { min: bound(i.min, d.min), max: bound(i.max, d.max) };
  if (!(range.max > range.min)) throw new ToolError('La fin de la plage doit être plus grande que le début.');
  return { node, t, now, range };
}
/** Grandeur désignée par son nom. À égalité, celle de l'équipement réglé l'emporte ; sinon on demande de préciser. */
export function findOutput(list: Output[], q: string, prefer: string, unitId?: string): Output {
  const pool = unitId ? list.filter((o) => o.nodeId === unitId) : list, rated = pool.map((o) => ({ o, s: o.id === q ? 2 : Math.max(score(q, o.label), score(q, `${o.label} ${o.unit}`)) + (o.id.includes('|r|') ? 0.03 : 0) })), top = Math.max(0, ...rated.map((x) => x.s));
  if (top < 0.5) throw new ToolError(`Je ne trouve pas de résultat « ${q} ». Exemples : ${names(pool.filter((o) => o.id.includes('|r|')).map((o) => `${o.label} de ${o.unit}`))}.`);
  const best = rated.filter((x) => x.s > top - 0.02).map((x) => x.o), mine = best.filter((o) => o.nodeId === prefer);
  if (best.length === 1) return best[0];
  if (mine.length === 1) return mine[0];
  throw new ToolError(`Plusieurs résultats possibles : ${names(best.map((o) => `${o.label} de ${o.unit}`))}. Précisez lequel.`);
}
async function base(fs: Flowsheet) {
  const r = await solve(fs), list = outputs(fs, r);
  if (!usable(r)) throw new ToolError('Le calcul du procédé affiché n\'aboutit pas : corrigez-le avant de l\'étudier.');
  return { r, list };
}
const at = (t: Target, v: number) => show(v, t.dim, 4);

export async function findValue(i: ToolInput<'find_value_for_target'>): Promise<Outcome> {
  const fs = structuredClone(useApp.getState().fs), { node, t, now, range } = setting(fs, i, true), { r, list } = await base(fs), out = findOutput(list, i.output, node.id, i.outputUnitId && findNode(fs, i.outputUnitId).id), goal = parseSi(i.target, i.unit, out.dim);
  if (goal === null) throw new ToolError(`L'unité « ${i.unit} » ne convient pas à « ${out.label} » (${unitOf(out.dim) || 'sans unité'}).`);
  const s = await seek(fs, node.id, t, out.id, goal, range, solve), want = `${out.label} de ${out.unit} à ${show(goal, out.dim, 6)}`, title = `${t.label} de ${node.name}`;
  useStudy.getState().prepare({ tab: 'objectif', nodeId: node.id, key: t.key, wide: range, goalOut: out.id, goal, base: { fs, r }, search: { s, sig: signature(fs, node.id, t.key), goal, out } });
  const rows: Row[] = [{ label: 'Valeur actuelle', value: `${at(t, now)}, soit ${show(read(fs, r, out.id), out.dim, 4)}` }, ...s.hits.map((h) => ({ label: h.exact ? 'Solution' : 'Au plus près', value: `${at(t, h.x)}, soit ${show(h.y, out.dim, 4)}` }))], alerts = s.hits.flatMap((h) => h.r.alerts.filter((a) => a.level === 'critique').map((a) => `${at(t, h.x)} : ${a.message}`));
  const data = { reglage: title, objectif: want, plageExploree: `${at(t, range.min)} à ${at(t, range.max)}`, solutions: s.hits.map((h) => ({ valeur: at(t, h.x), resultat: show(h.y, out.dim, 4), exact: h.exact })), alertes: alerts, etat: 'rien n\'a été modifié dans le procédé', ...(s.hits.length ? {} : { nonAtteint: true, auPlusPres: s.best && { valeur: at(t, s.best.x), resultat: show(s.best.y, out.dim, 4) } }) };
  let say: string;
  if (s.hits.length) say = `${want} : il faut ${t.label.toLowerCase()} à ${s.hits.map((h) => at(t, h.x)).join(s.hits.every((h) => h.exact) ? ' ou ' : ' (juste avant) ou ')}${s.hits.every((h) => h.exact) ? '' : ' (juste après), car ce réglage est un nombre entier'}.${alerts[0] ? ` Attention, alerte à ${alerts[0]}` : ''} Je n'ai rien modifié.`;
  else if (s.jump) say = `${want} : impossible à tenir. Vers ${at(t, s.jump.min)}, le procédé change brusquement de régime et saute cette valeur.`;
  else if (s.best) say = `${want} n'est pas atteint avec ${t.label.toLowerCase()} entre ${at(t, range.min)} et ${at(t, range.max)}. Au plus près : ${show(s.best.y, out.dim, 4)} pour ${at(t, s.best.x)}.`;
  else say = 'Aucun calcul n\'a abouti dans cette plage.';
  return { status: 'ok', say, data, rows: [...rows, ...alerts.map((a) => ({ label: 'Alerte', value: a })), { label: 'Pour voir la courbe ou appliquer', value: 'bouton « Étudier », déjà rempli' }] };
}

export async function sweepParam(i: ToolInput<'sweep_unit_param'>): Promise<Outcome> {
  const fs = structuredClone(useApp.getState().fs), { node, t, range } = setting(fs, i, false), { r, list } = await base(fs);
  const own = list.filter((o) => o.nodeId === node.id && o.id.includes('|r|')), any = list.filter((o) => o.id.includes('|r|')), outs = i.outputs?.length ? i.outputs.slice(0, 4).map((q) => findOutput(list, q, node.id)) : (own.length ? own : any).slice(0, 2);
  if (!outs.length) throw new ToolError('Ce procédé n\'a pas de résultat à suivre.');
  const pts = await sweep(fs, node.id, t, grid(range, 11, isWhole(t)), solve), lost = pts.filter((p) => !usable(p.r)).length, bad = zones(pts.filter((p) => usable(p.r)));
  useStudy.getState().prepare({ tab: 'varier', nodeId: node.id, key: t.key, range, outs: outs.map((o) => o.id), base: { fs, r } });
  const text = outs.map((o) => {
    const v = pts.map((p) => ({ x: p.x, y: read(fs, p.r, o.id) })).filter((p) => Number.isFinite(p.y)), a = v[0], b = v[v.length - 1];
    if (!a) return { o, line: 'aucun calcul abouti' };
    const hi = v.reduce((m, p) => (p.y > m.y ? p : m)), lo = v.reduce((m, p) => (p.y < m.y ? p : m)), f = (y: number) => show(y, o.dim), size = 0.02 * (hi.y - lo.y);
    if (f(hi.y) === f(lo.y)) return { o, line: `ne change pas, ${f(a.y)}` };
    const peak = hi.y - Math.max(a.y, b.y) > size ? `, maximum ${f(hi.y)} vers ${at(t, hi.x)}` : Math.min(a.y, b.y) - lo.y > size ? `, minimum ${f(lo.y)} vers ${at(t, lo.x)}` : '';
    return { o, line: `de ${f(a.y)} à ${f(b.y)}${peak}` };
  });
  if (i.showCurve) void useStudy.getState().show('varier');
  const span = `${at(t, range.min)} à ${at(t, range.max)}`, zone = bad.map((z) => `${z.from === z.to ? at(t, z.from) : `de ${at(t, z.from)} à ${at(t, z.to)}`} : ${z.message}`);
  return {
    status: 'ok', say: `${t.label} de ${node.name}, de ${span}. ${text.map((x) => `${x.o.label} : ${x.line}.`).join(' ')}${zone[0] ? ` Alerte ${zone[0]}` : ''}${lost ? ` ${lost} calcul${lost > 1 ? 's' : ''} sur ${pts.length} n'${lost > 1 ? 'ont' : 'a'} pas abouti.` : ''}`,
    data: { reglage: `${t.label} de ${node.name}`, plage: span, points: pts.map((p) => ({ valeur: at(t, p.x), ...Object.fromEntries(outs.map((o) => [`${o.label} (${o.unit})`, usable(p.r) ? show(read(fs, p.r, o.id), o.dim) : 'calcul non abouti'])) })), alertes: zone, etat: 'rien n\'a été modifié dans le procédé' },
    rows: [{ label: 'Plage', value: span }, ...text.map((x) => ({ label: x.o.label, value: x.line })), ...zone.map((z) => ({ label: 'Alerte', value: z })), { label: 'Courbe', value: 'bouton « Étudier », déjà rempli' }],
  };
}
