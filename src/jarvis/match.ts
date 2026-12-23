/** Correspondance floue, sans accent ni casse, entre une phrase et les noms du procédé. */
import { fullParams } from '../engine/flowsheet';
import type { Flowsheet, ProcessNode, UnitType } from '../engine/schema';
import { unitModel } from '../engine/units';
import { targets, type Target } from './params';

const NUMBERS: Record<string, string> = { zero: '0', deux: '2', trois: '3', quatre: '4', cinq: '5', six: '6', sept: '7', huit: '8', neuf: '9', dix: '10', quinze: '15', vingt: '20', trente: '30', quarante: '40', cinquante: '50', soixante: '60', cent: '100' };
/** Minuscules sans accents ; garde les signes utiles aux nombres et aux unités */
export function normalize(t: string): string {
  return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'`]/g, ' ').replace(/œ/g, 'oe').replace(/−/g, '-').replace(/²/g, '2').replace(/³/g, '3').replace(/[«»"!?;:()]/g, ' ')
    .replace(/(\d)[\s\u202f](?=\d{3}\b)/g, '$1').replace(/(\d),(\d)/g, '$1.$2').replace(/[.,](?=\s|$)/g, ' ').replace(/\bpour ?cents?\b/g, '%').replace(/[a-z]+/g, (w) => NUMBERS[w] ?? w).replace(/\s+/g, ' ').trim();
}
const STOP = new Set(['le', 'la', 'l', 'les', 'de', 'du', 'des', 'd', 'un', 'une', 'a', 'au', 'en', 'et', 'sur', 'vers', 'dans', 'moi', 'mon', 'ma']);
const words = (t: string) => normalize(t).replace(/[^a-z0-9. ]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w));
function lev(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length];
}
const near = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && !/\d/.test(a + b) && (a.replace(/s$/, '') === b.replace(/s$/, '') || lev(a, b) <= (Math.min(a.length, b.length) >= 8 ? 2 : Math.min(a.length, b.length) >= 5 ? 1 : 0)));
/** 0 si un mot demandé manque ; 1 si les deux expressions coïncident */
export function score(query: string, name: string): number {
  const q = words(query), n = words(name);
  if (!q.length || !n.length) return 0;
  if (q.join('') === n.join('')) return 1;
  return q.every((w) => n.some((x) => near(w, x))) ? 0.5 + 0.45 * Math.min(1, q.length / n.length) : 0;
}

export type Match<T> = { one: T } | { many: T[] } | { none: true };
function best<T>(list: { v: T; s: number }[], min = 0.5): Match<T> {
  const top = Math.max(0, ...list.map((x) => x.s));
  if (top < min) return { none: true };
  const w = list.filter((x) => x.s > top - 0.02).map((x) => x.v);
  return w.length === 1 ? { one: w[0] } : { many: w };
}
const KIND: Partial<Record<UnitType, string[]>> = {
  cstr: ['reacteur', 'cuve', 'reacteur agite'], cstr_cascade: ['cascade', 'reacteur', 'cuves'], pfr: ['reacteur', 'reacteur piston', 'reacteur tubulaire'], fixed_bed: ['reacteur', 'lit fixe', 'lit'], semi_batch: ['reacteur', 'cuve'], fluidized_bed: ['reacteur', 'lit fluidise', 'lit'], bioreactor: ['reacteur', 'bioreacteur', 'fermenteur'],
  hx_double_pipe: ['echangeur'], hx_shell_tube: ['echangeur', 'calandre'], hx_plate: ['echangeur', 'echangeur a plaques'], air_cooler: ['aerorefrigerant', 'echangeur'], reboiler_condenser: ['rebouilleur', 'condenseur'],
  flash_vl: ['ballon', 'flash', 'separateur'], distillation_trays: ['colonne', 'distillation'], packed_column: ['colonne', 'absorbeur'], decanter_ll: ['decanteur'], hydrocyclone: ['cyclone'], evaporator_multi_effect: ['evaporateur'], filter: ['filtre'],
  feed: ['alimentation'], product: ['sortie', 'produit'], mixer: ['melangeur'], splitter: ['diviseur', 'purge'], pump_compressor: ['pompe', 'compresseur'], valve: ['vanne'], cip_line: ['nettoyage', 'ligne'],
};
export const matchUnit = (fs: Flowsheet, q: string): Match<ProcessNode> =>
  best(fs.nodes.map((n) => ({ v: n, s: Math.max(score(q, n.name), score(q, n.id), 0.97 * Math.max(0, ...[unitModel(n.type).label, ...(KIND[n.type] ?? [])].map((k) => score(q, k)))) })));

const SYN: Record<string, string[]> = {
  purge: ['purge', 'taux de purge', 'fraction purgee'], R: ['reflux', 'taux de reflux'], Tc: ['temperature du caloporteur', 'temperature de refroidissement', 'temperature de la double enveloppe', 'refroidissement', 'caloporteur'], Tset: ['temperature', 'consigne de temperature'], UA: ['ua', 'coefficient d echange'], U: ['coefficient d echange', 'u'],
  V: ['volume'], P: ['pression'], Pout: ['pression', 'pression de sortie'], D: ['diametre'], L: ['longueur'], N: ['nombre de plateaux', 'plateaux', 'nombre de cuves', 'nombre d effets'], rpm: ['agitation', 'vitesse d agitation'], EM: ['efficacite', 'efficacite de murphree'], T: ['temperature', 'temperature d alimentation', 'temperature d entree'],
  flows: ['debit', 'debit d alimentation', 'debit total'], deact: ['desactivation', 'desactivation du catalyseur'], Tmax: ['temperature limite'], config: ['circulation', 'configuration'], tDose: ['duree de dosage', 'dosage'], dF: ['distillat', 'soutirage'], dP: ['pression de filtration'], S: ['surface'], feed: ['plateau d alimentation'],
};
export interface ParamHit { node: ProcessNode; target: Target }
/** Cherche dans tout le procédé, ou dans un équipement. L'équipement sélectionné départage les homonymes. */
export function matchParam(fs: Flowsheet, q: string, only?: ProcessNode, selected?: string | null): Match<ParamHit> {
  const all = (only ? [only] : fs.nodes).flatMap((node) => targets(fs, node).map((target) => ({ v: { node, target }, s: Math.max(score(q, target.label), q.trim() === normalize(target.key) ? 1 : 0, ...(SYN[target.key] ?? []).map((k) => score(q, k))) - (target.active ? 0 : 0.2) }))), m = best(all);
  if ('many' in m && selected) { const mine = m.many.filter((h) => h.node.id === selected); if (mine.length === 1) return { one: mine[0] }; }
  return m;
}
export const currentValue = (h: ParamHit) => h.target.get(fullParams(h.node));
