/**
 * Actions correctives. Chaque candidate est calculée par le moteur sur une copie du procédé ;
 * n'est proposée que la première qui lève l'alerte sans en créer de critique.
 */
import { fullParams } from '../engine/flowsheet';
import type { Flowsheet, SimulationResult } from '../engine/schema';
import { patched, resolve, showValue, targets } from './params';
import { alertKey, diff } from './report';
import { LOOP_CODES, type Signal } from './proactiveMonitor';
import type { Patch } from './toolSchemas';

export interface Fix { label: string; effect: string; input: Patch }
type Step = { key: string; to: (v: number) => number };
const times = (key: string, ...k: number[]): Step[] => k.map((q) => ({ key, to: (v) => v * q })), plus = (key: string, ...d: number[]): Step[] => d.map((q) => ({ key, to: (v) => v + q }));
const COOLING = [...times('UA', 1.25, 1.5), ...times('U', 1.25, 1.5), ...plus('Tc', -5, -10, -20, -40), ...times('UA', 2)];
const THERMAL = ['EMBALLEMENT', 'POINT_CHAUD', 'EXOTHERMIE', 'MONTEE', 'DERIVE_THERMIQUE'];
const COOLED = [...THERMAL, 'ACCUMULATION_REACTIF'];
const STEPS: Record<string, Step[]> = {
  ...Object.fromEntries(THERMAL.map((t) => [t, COOLING])),
  ACCUMULATION_REACTIF: [...times('tDose', 1.25, 1.5, 2, 3), ...COOLING],
  ENGORGEMENT: [...times('R', 0.9, 0.75, 0.6), ...times('D', 1.1, 1.25, 1.5)], ENTRAINEMENT: times('D', 1.1, 1.25, 1.5, 2),
  CAVITATION: plus('zAsp', 1, 2, 4), PLEURAGE: times('Ah', 0.8, 0.6), DEBORDEMENT: times('V', 1.1, 1.25, 1.5),
};
const LOOP: Step[] = [0.05, 0.08, 0.15].map((p) => ({ key: 'purge', to: (v) => Math.max(v, p) }));

export async function findFix(fs: Flowsheet, s: Signal, solve: (fs: Flowsheet) => Promise<SimulationResult>): Promise<Fix | null> {
  const loop = LOOP_CODES.includes(s.type), nodes = loop ? fs.nodes.filter((n) => n.type === 'splitter') : fs.nodes.filter((n) => n.id === s.unitId), steps = loop ? LOOP : (STEPS[s.type] ?? []);
  if (!steps.length || !nodes.length) return null;
  const codes = s.type === 'DERIVE_THERMIQUE' ? THERMAL : loop ? LOOP_CODES : [s.type], base = await solve(fs);
  const present = (r: SimulationResult) => r.alerts.some((a) => a.level !== 'info' && codes.includes(a.code) && (loop || a.nodeId === s.unitId));
  // Alerte propre au transitoire : un calcul permanent ne prouverait rien
  if (!present(base)) return null;
  const known = new Set(base.alerts.filter((a) => a.level === 'critique').map(alertKey));
  for (const node of nodes) for (const st of steps) {
    const t = targets(fs, node).find((x) => x.key === st.key && x.active), old = t?.get(fullParams(node));
    if (!t || typeof old !== 'number' || st.to(old) === old) continue;
    const input: Patch = { unitId: node.id, paramKey: st.key, value: st.to(old), unit: 'SI' };
    let next: Flowsheet;
    try { next = patched(fs, [input]); } catch { continue; /* hors des bornes du paramètre */ }
    const r = await solve(next);
    if (!r.converged || present(r) || r.alerts.some((a) => a.level === 'critique' && !known.has(alertKey(a)))) continue;
    const { si } = resolve(fs, input), rows = diff(fs, base, r, [node.id], 30), best = rows.find((x) => (COOLED.includes(s.type) ? /maximale|point chaud|MTSR|Température/i : s.type === 'ENGORGEMENT' ? /engorgement/i : /$^/).test(x.label)) ?? rows[0];
    // Les chiffres d'un calcul non convergé ne se comparent pas
    const how = !base.converged ? 'la boucle converge à nouveau et l\'alerte disparaît' : `l'alerte disparaît${best ? `, ${best.label.split(' · ')[1]} : ${best.before} → ${best.after}` : ''}`;
    return { input, label: `${Number(si) > old ? 'Augmenter' : 'Réduire'} « ${t.label} » de ${showValue(t, old)} à ${showValue(t, si)}`, effect: `Vérifié par le calcul en régime permanent : ${how}.` };
  }
  return null;
}
