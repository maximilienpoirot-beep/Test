/** Conseils de l'atelier : ce qui manque pour que le procédé se calcule, et la correction proposée quand elle est sans ambiguïté. */
import { buildContext } from '../engine/flowsheet';
import { checkStoichiometry } from '../engine/formula';
import type { Flowsheet, ProcessNode, SimulationResult } from '../engine/schema';
import { unitModel } from '../engine/units';
import { recP } from '../engine/units/base';
import { closeOutlets, freePorts, link, newNode, nodeOf, STEP } from './build';

export type Step = 1 | 2 | 3 | 4;
export interface Advice { key: string; step: Step; /** Bloquant : le calcul n'a pas de sens tant que ce n'est pas réglé */ blocking: boolean; text: string; nodeId?: string; fix?: { label: string; apply: (d: Flowsheet) => void } }

export const isReactor = (n: ProcessNode) => unitModel(n.type).category === 'Réaction';
const flowsOf = (n: ProcessNode) => recP({ v: n.params.flows ?? { eau: 1 } }, 'v');
const total = (n: ProcessNode) => Object.values(flowsOf(n)).reduce((a, b) => a + b, 0);
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}`);

export function advise(fs: Flowsheet, result: SimulationResult | null): Advice[] {
  const out: Advice[] = [], name = (id: string) => fs.compounds.find((c) => c.id === id)?.name ?? id, feeds = fs.nodes.filter((n) => n.type === 'feed');
  if (!fs.compounds.length) out.push({ key: 'composes', step: 1, blocking: true, text: 'Choisissez les composés présents dans le procédé.' });

  for (const r of fs.reactions) {
    const v = Object.values(r.stoich);
    if (!v.some((x) => x < 0) || !v.some((x) => x > 0)) out.push({ key: `rx-${r.id}`, step: 2, blocking: true, text: `« ${r.name} » : il faut au moins un réactif et un produit.` });
    else if (!checkStoichiometry(r.stoich, fs.compounds).ok) out.push({ key: `rx-${r.id}`, step: 2, blocking: true, text: `« ${r.name} » n'est pas équilibrée : le bilan matière sera faux.` });
  }
  if (!fs.nodes.length) { if (fs.compounds.length) out.push({ key: 'vide', step: 3, blocking: true, text: 'Choisissez un modèle de départ, ou ajoutez un équipement.' }); return out; }

  // Raccordements
  const open = (n: ProcessNode) => freePorts(fs, n, 'in').filter((p) => p.required);
  for (const n of fs.nodes) for (const p of open(n)) out.push({
    key: `in-${n.id}-${p.id}`, step: 3, blocking: true, nodeId: n.id, text: `${n.name} : « ${p.label} » n'est pas reliée.`,
    ...(n.type === 'product' || !fs.compounds.length ? {} : { fix: { label: 'Ajouter une alimentation', apply: (d: Flowsheet) => { const f = newNode(d, 'feed', n.position.x - STEP.x, n.position.y); link(d, { source: f.id, sourcePort: 'out', target: n.id, targetPort: p.id }); } } }),
  });
  if (!feeds.length && !out.some((a) => a.step === 3 && a.fix)) out.push({ key: 'sans-alim', step: 3, blocking: true, text: 'Aucune alimentation : rien n\'entre dans le procédé.' });
  for (const n of feeds) {
    if (freePorts(fs, n, 'out').length) {
      const c = fs.nodes.flatMap((m) => open(m).map((p) => ({ m, p })));
      out.push({ key: `out-${n.id}`, step: 3, blocking: true, nodeId: n.id, text: `${n.name} n'est reliée à rien.`, ...(c.length === 1 ? { fix: { label: `Relier à ${c[0].m.name}`, apply: (d: Flowsheet) => link(d, { source: n.id, sourcePort: 'out', target: c[0].m.id, targetPort: c[0].p.id }) } } : {}) });
    }
    if (!(total(n) > 0)) out.push({ key: `debit-${n.id}`, step: 4, blocking: true, nodeId: n.id, text: `${n.name} : le débit est nul.` });
  }

  // Réactions et réacteurs
  const reactors = fs.nodes.filter(isReactor);
  if (reactors.length && !fs.reactions.length) out.push({ key: 'sans-rx', step: 2, blocking: false, text: `${list(reactors.map((n) => n.name))} : sans réaction, rien ne se transforme.` });
  if (!reactors.length && fs.reactions.length) out.push({ key: 'sans-reacteur', step: 3, blocking: false, text: 'Une réaction est définie, mais aucun réacteur ne peut l\'accueillir.' });
  if (reactors.length && feeds.length) {
    const active = new Set(buildContext(fs).rx.map((r) => r.spec.id)), fed = new Set(feeds.flatMap((n) => Object.entries(flowsOf(n)).filter(([, v]) => v > 0).map(([id]) => id)));
    for (const r of fs.reactions) if (!active.has(r.id)) {
      const miss = Object.entries(r.stoich).filter(([id, v]) => v < 0 && !fed.has(id)), have = Object.entries(r.stoich).filter(([id, v]) => v < 0 && fed.has(id)), f = feeds.find((n) => have.some(([id]) => (flowsOf(n)[id] ?? 0) > 0)) ?? feeds[0];
      if (!miss.length) continue;
      // Débit ajouté en proportion de l'équation, d'après le réactif déjà présent
      const ref = have.map(([id, v]) => (flowsOf(f)[id] ?? 0) / -v).filter((x) => x > 0), base = ref.length ? Math.min(...ref) : 1;
      out.push({
        key: `reactif-${r.id}`, step: 4, blocking: false, nodeId: f.id, text: `« ${r.name} » ne démarre pas : il manque ${list(miss.map(([id]) => name(id)))} dans les alimentations.`,
        fix: { label: `Ajouter à ${f.name}`, apply: (d) => { const n = nodeOf(d, f.id); if (n) n.params.flows = { ...flowsOf(n), ...Object.fromEntries(miss.map(([id, v]) => [id, -v * base])) }; } },
      });
    }
  }
  const free = fs.nodes.filter((n) => n.type !== 'feed').reduce((a, n) => a + freePorts(fs, n, 'out').length, 0);
  if (free) out.push({ key: 'sorties', step: 3, blocking: false, text: free > 1 ? `${free} sorties ne sont reliées à rien.` : 'Une sortie n\'est reliée à rien.', fix: { label: free > 1 ? 'Ajouter les sorties' : 'Ajouter la sortie', apply: closeOutlets } });

  // Une fois le montage complet, les alertes du moteur prennent le relais
  if (!out.some((a) => a.blocking)) for (const a of result?.alerts ?? []) if (a.level === 'critique') out.push({ key: `alerte-${a.code}-${a.nodeId ?? ''}`, step: 4, blocking: false, text: `${a.nodeId ? `${nodeOf(fs, a.nodeId)?.name ?? ''} : ` : ''}${a.message}`, nodeId: a.nodeId });
  return out.sort((a, b) => Number(b.blocking) - Number(a.blocking) || a.step - b.step);
}

export type StepState = 'fait' | 'alerte' | 'vide';
/** État des quatre étapes. Un procédé sans réaction est valable : l'étape 2 reste alors simplement vide. */
export function steps(fs: Flowsheet, advice: Advice[]): Record<Step, StepState> {
  const bad = (s: Step) => advice.some((a) => a.step === s), of = (s: Step, some: boolean): StepState => (bad(s) && (some || s === 4) ? 'alerte' : some ? 'fait' : 'vide');
  return { 1: of(1, fs.compounds.length > 0), 2: of(2, fs.reactions.length > 0), 3: of(3, fs.nodes.length > 0), 4: fs.nodes.length && !advice.some((a) => a.blocking) ? of(4, true) : 'vide' };
}
