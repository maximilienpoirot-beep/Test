/** Modèles de départ : une chaîne d'équipements déjà reliée, avec des réglages de départ que l'utilisateur ajuste ensuite. */
import { buildContext } from '../engine/flowsheet';
import { solveSteady } from '../engine/solverSteady';
import type { Flowsheet, Params, ReactionSpec, UnitType } from '../engine/schema';
import { arrange, closeOutlets, link, newNode, nodeOf } from './build';

interface FeedStart { name: string; port?: string; params: Params }
interface Start { reactor: UnitType; params: Params; feeds: FeedStart[] }

/** Conditions de départ des réactions types : celles des scénarios et des tests du moteur, pas des conditions optimisées */
const STARTS: Record<string, Start> = {
  hydratation_op: { reactor: 'cstr', params: { V: 1.2, P: 5e5, mode: 'isotherme', Tset: 318.15, phase: 'L' }, feeds: [{ name: 'Réactifs', params: { T: 297.15, P: 5e5, phase: 'L', flows: { oxyde_propylene: 5, eau: 100 } } }] },
  hydrogenation: { reactor: 'cstr', params: { V: 2.5, P: 2e6, mode: 'isotherme', Tset: 480, phase: 'G', wCat: 800, Tmax: 540 }, feeds: [{ name: 'Benzène', params: { T: 300, P: 2e6, flows: { benzene: 1 } } }, { name: 'Hydrogène', params: { T: 300, P: 2e6, flows: { h2: 3.2 } } }] },
  esterification: { reactor: 'cstr', params: { V: 5, P: 3e5, mode: 'isotherme', Tset: 353.15, phase: 'L' }, feeds: [{ name: 'Acide et alcool', params: { T: 298.15, P: 3e5, phase: 'L', flows: { acide_acetique: 1, ethanol: 1 } } }] },
  methanation: { reactor: 'fixed_bed', params: { L: 3, D: 0.03, nt: 60, Tc: 520, U: 120, Tmax: 730 }, feeds: [{ name: 'Gaz de synthèse', params: { T: 520, P: 1e6, flows: { co: 0.35, h2: 11.5 } } }] },
  polymerisation_styrene: { reactor: 'cstr', params: { V: 5, P: 3e5, mode: 'isotherme', Tset: 363.15, phase: 'L' }, feeds: [{ name: 'Styrène et amorceur', params: { T: 298.15, P: 3e5, phase: 'L', flows: { styrene: 0.5, amorceur: 0.006 } } }] },
  croissance_aerobie: { reactor: 'bioreactor', params: { V: 10 }, feeds: [{ name: 'Milieu', port: 'liq', params: { T: 298.15, phase: 'L', flows: { eau: 30, substrat: 0.02, nh3: 0.03, biomasse: 1e-6 } } }, { name: 'Oxygène', port: 'gaz', params: { T: 298.15, flows: { o2: 0.63 } } }] },
};

/** Dans une boucle, le gaz recyclé revient froid : un lit fixe sans préchauffeur ne démarrerait pas, d'où un réacteur isotherme */
const LOOP: Record<string, Start> = {
  methanation: { reactor: 'cstr', params: { V: 1, P: 1e6, mode: 'isotherme', Tset: 540, phase: 'G', wCat: 800, Tmax: 730 }, feeds: [{ name: 'Gaz de synthèse', params: { T: 300, P: 1e6, flows: { co: 1, h2: 3.2 } } }] },
};

/** Réaction écrite par l'utilisateur : réactifs en proportions de l'équation, réacteur isotherme à régler */
function generic(r: ReactionSpec): Start {
  const flows = Object.fromEntries(Object.entries(r.stoich).filter(([, v]) => v < 0).map(([id, v]) => [id, -v])), gas = r.phase === 'G', T = gas ? 500 : 323.15, P = gas ? 1e6 : 3e5;
  const feed: Params = { T: 298.15, P, flows }; if (!gas) feed.phase = 'L';
  const p: Params = { V: 1, P, mode: 'isotherme', Tset: T, phase: gas ? 'G' : 'L' }; if (r.kinetics.type === 'langmuir') p.wCat = 800;
  return { reactor: 'cstr', params: p, feeds: [{ name: 'Réactifs', params: feed }] };
}
/** La réaction principale est la première qui n'est pas la simple décomposition d'un amorceur */
export const mainReaction = (fs: Flowsheet) => fs.reactions.find((r) => r.id !== 'decomposition_amorceur') ?? fs.reactions[0];
const volatile = (fs: Flowsheet) => fs.compounds.filter((c) => c.kind === 'condensable');
/** Fluide de l'échangeur : l'eau si elle est là, sinon le composé le moins volatil */
const fluid = (fs: Flowsheet) => volatile(fs).find((c) => c.id === 'eau') ?? volatile(fs).sort((a, b) => b.Tb - a.Tb)[0];
/** Couple à distiller : écart d'ébullition le plus proche de 30 K. Sous 5 K, la séparation demanderait une colonne démesurée. */
function pair(fs: Flowsheet) {
  const v = volatile(fs), all = v.flatMap((a, i) => v.slice(i + 1).map((b) => ({ ids: [a.id, b.id], gap: Math.abs(a.Tb - b.Tb) }))).filter((q) => q.gap > 5);
  return all.sort((a, b) => Math.abs(a.gap - 30) - Math.abs(b.gap - 30))[0] ?? null;
}

export type TemplateId = 'reacteur' | 'separation' | 'boucle' | 'distillation' | 'echangeur';
export interface Template { id: TemplateId; title: string; text: string; chain: UnitType[]; /** Raison pour laquelle le modèle ne convient pas, ou null */ blocked: (fs: Flowsheet) => string | null; build: (d: Flowsheet) => void }

const rx = (fs: Flowsheet) => (fs.reactions.length ? null : 'Demande une réaction (étape 2).');
function reaction(d: Flowsheet, loop = false): string {
  const main = mainReaction(d), s = (loop && LOOP[main.id]) || STARTS[main.id] || generic(main), known = (f: Params['flows']) => Object.fromEntries(Object.entries(f as Record<string, number>).filter(([id]) => d.compounds.some((c) => c.id === id)));
  const r = newNode(d, s.reactor, 0, 0, structuredClone(s.params), 'Réacteur'), direct = s.feeds.some((f) => f.port);
  const mix = !direct && (loop || s.feeds.length > 1) ? newNode(d, 'mixer', 0, 0, {}, 'Mélangeur') : null;
  s.feeds.forEach((f, i) => { const n = newNode(d, 'feed', 0, 0, { ...f.params, flows: known(f.params.flows) }, f.name); link(d, { source: n.id, sourcePort: 'out', target: mix ? mix.id : r.id, targetPort: f.port ?? (mix ? `in${i + 1}` : 'in') }); });
  if (mix) link(d, { source: mix.id, sourcePort: 'out', target: r.id, targetPort: 'in' });
  return r.id;
}

/** Ballon réglé sur le mélange réel : le moteur donne la composition qui sort du réacteur, puis la température où il se sépare */
function flashAfter(d: Flowsheet, id: string, P: number): string {
  const trial = solveSteady(d), s = trial.nodes[id]?.outlets.out, { th } = buildContext(d), f = newNode(d, 'flash_vl', 0, 0, { mode: 'TP', P, T: 308.15 }, 'Séparateur');
  if (s && s.m > 0) {
    // Avec des gaz permanents, un simple refroidissement suffit à condenser les produits
    const gas = s.n.some((v, i) => v > 0 && th.comps[i].kind === 'gaz'), x = s.n.map((v, i) => (th.comps[i].kind === 'condensable' ? v : 0));
    if (!gas && x.some((v) => v > 0)) {
      // Température qui vaporise la moitié des composés volatils
      const tot = s.n.reduce((a, b) => a + b, 0), goal = x.reduce((a, b) => a + b, 0) / tot / 2;
      let lo = 200, hi = 700;
      for (let i = 0; i < 40; i++) { const T = (lo + hi) / 2; if (th.streamTP(s.n, T, P).beta < goal) lo = T; else hi = T; }
      f.params.T = Math.round(hi * 10) / 10;
    }
  }
  link(d, { source: id, sourcePort: 'out', target: f.id, targetPort: 'in' });
  return f.id;
}
const pressure = (d: Flowsheet, id: string) => { const p = nodeOf(d, id)?.params.P, feed = d.nodes.find((n) => n.type === 'feed')?.params.P; return typeof p === 'number' ? p : typeof feed === 'number' ? feed : 101325; };
const finish = (d: Flowsheet) => { closeOutlets(d); arrange(d); };

export const TEMPLATES: Template[] = [
  { id: 'reacteur', title: 'Réacteur seul', text: 'Pour étudier la réaction : conversion, chaleur dégagée, volume.', chain: ['feed', 'cstr', 'product'], blocked: rx, build: (d) => { reaction(d); finish(d); } },
  { id: 'separation', title: 'Réacteur et séparateur', text: 'Un ballon sépare la vapeur et le liquide après la réaction.', chain: ['feed', 'cstr', 'flash_vl', 'product'],
    blocked: (fs) => rx(fs) ?? (mainReaction(fs).kinetics.type === 'monod' ? 'Le bioréacteur sépare déjà le gaz et le liquide.' : volatile(fs).length ? null : 'Demande au moins un composé volatil.'),
    build: (d) => { const r = reaction(d), P = pressure(d, r); flashAfter(d, r, P > 5e5 ? 0.95 * P : 101325); finish(d); } },
  { id: 'boucle', title: 'Boucle avec recyclage', text: 'Le gaz qui n\'a pas réagi revient au réacteur, avec une purge.', chain: ['mixer', 'cstr', 'flash_vl', 'splitter', 'pump_compressor'],
    blocked: (fs) => rx(fs) ?? (mainReaction(fs).phase === 'G' ? null : 'Conçu pour une réaction en phase gaz.'),
    build: (d) => {
      const r = reaction(d, true), m = d.nodes.find((n) => n.type === 'mixer')!, P = pressure(d, r), f = flashAfter(d, r, 0.95 * P);
      const s = newNode(d, 'splitter', 0, 0, { purge: 0.1 }, 'Diviseur'), k = newNode(d, 'pump_compressor', 0, 0, { Pout: P }, 'Compresseur');
      link(d, { source: f, sourcePort: 'vap', target: s.id, targetPort: 'in' }); link(d, { source: s.id, sourcePort: 'out1', target: k.id, targetPort: 'in' }); link(d, { source: k.id, sourcePort: 'out', target: m.id, targetPort: 'in3' });
      finish(d); loopBack(d, k.id);
    } },
  { id: 'distillation', title: 'Colonne à distiller', text: 'Sépare un mélange selon la volatilité des composés.', chain: ['feed', 'distillation_trays', 'product'], blocked: (fs) => (volatile(fs).length < 2 ? 'Demande au moins deux composés volatils.' : pair(fs) ? null : 'Vos composés bouillent presque à la même température.'),
    build: (d) => {
      const q = pair(d)!, flows = Object.fromEntries(q.ids.map((id) => [id, 10])), f = newNode(d, 'feed', 0, 0, { T: 298.15, P: 101325, phase: 'L', flows }, 'Mélange à séparer'), c = newNode(d, 'distillation_trays', 0, 0, q.gap > 60 ? { N: 4, feed: 2 } : { N: 12, feed: 6 }, 'Colonne');
      link(d, { source: f.id, sourcePort: 'out', target: c.id, targetPort: 'in' });
      const th = buildContext(d).th; f.params.T = Math.floor(th.bubbleT(th.ids.map((i) => flows[i] ?? 0), 101325) - 5);
      finish(d);
    } },
  { id: 'echangeur', title: 'Échangeur de chaleur', text: 'Un courant chaud réchauffe un courant froid.', chain: ['feed', 'hx_double_pipe', 'product'], blocked: (fs) => (volatile(fs).length ? null : 'Demande au moins un liquide volatil, comme l\'eau.'),
    build: (d) => {
      const id = fluid(d).id, th = buildContext({ ...d, nodes: [{ id: 'x', type: 'feed', name: '', position: { x: 0, y: 0 }, params: { flows: { [id]: 1 } } }], edges: [], reactions: [] }).th, Tb = th.bubbleT([1], 3e5), e = newNode(d, 'hx_double_pipe', 0, 0, { L: 40, Di: 0.04, De: 0.065 }, 'Échangeur');
      for (const [name, port, T, n] of [['Courant chaud', 'hin', Math.floor(Tb - 40), 50], ['Courant froid', 'cin', Math.floor(Math.min(293, Tb - 90)), 60]] as const) { const f = newNode(d, 'feed', 0, 0, { T, P: 3e5, phase: 'L', flows: { [id]: n } }, name); link(d, { source: f.id, sourcePort: 'out', target: e.id, targetPort: port }); }
      finish(d);
    } },
];
/** Le retour d'une boucle passe au-dessus du schéma */
function loopBack(d: Flowsheet, id: string) { const n = nodeOf(d, id); if (n) n.position = { x: 2 * 230 + 60, y: Math.min(...d.nodes.filter((q) => q.id !== id).map((q) => q.position.y)) - 160 }; }
export const blank = (name: string): Flowsheet => ({ version: 1, name, description: '', thermo: 'ideal', compounds: [], reactions: [], nodes: [], edges: [] });
