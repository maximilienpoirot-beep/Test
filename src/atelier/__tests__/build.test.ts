import { describe, expect, it } from 'vitest';
import { compounds, customCompound } from '../../engine/compounds';
import { PRESETS } from '../../engine/presets';
import { solveSteady } from '../../engine/solverSteady';
import type { Flowsheet } from '../../engine/schema';
import { advise, steps } from '../advice';
import { addAfter, addReaction, arrange, closeOutlets, freePorts, insertOn, join, newNode, nodeOf } from '../build';
import { blank } from '../templates';

const sheet = (...c: string[]) => { const d = blank('Essai'); d.compounds = compounds(...c); return d; };
const keys = (d: Flowsheet) => advise(d, null).map((a) => a.key);
const fix = (d: Flowsheet, key: string) => { const a = advise(d, null).find((q) => q.key === key); if (!a?.fix) throw new Error(`pas de correction pour ${key} : ${keys(d).join()}`); a.fix.apply(d); };

describe('construction', () => {
  it('ajouter après, insérer sur une liaison, fermer les sorties', () => {
    const d = sheet('eau', 'ethanol'), f = newNode(d, 'feed', 0, 0), b = addAfter(d, f.id, 'flash_vl')!;
    expect(addAfter(d, f.id, 'valve')).toBeNull(); expect(addAfter(d, b, 'feed')).toBeNull();
    const v = insertOn(d, d.edges[0].id, 'valve')!;
    expect(d.edges.map((e) => `${e.source}>${e.target}`).sort()).toEqual([`${f.id}>${v}`, `${v}>${b}`].sort());
    // L'aval a été poussé : l'ordre de gauche à droite est conservé
    expect(nodeOf(d, v)!.position.x - f.position.x).toBeGreaterThan(150); expect(nodeOf(d, b)!.position.x - nodeOf(d, v)!.position.x).toBeGreaterThan(150);
    closeOutlets(d); expect(d.nodes.filter((n) => n.type === 'product').map((n) => n.name)).toEqual(['Vapeur', 'Liquide']);
    expect(d.nodes.every((n) => !freePorts(d, n, 'out').length)).toBe(true);
  });
  it('un échangeur inséré garde le même fluide de part et d\'autre', () => {
    const d = sheet('eau'), f = newNode(d, 'feed', 0, 0); addAfter(d, f.id, 'product'); const h = insertOn(d, d.edges[0].id, 'hx_double_pipe')!;
    expect(d.edges.find((e) => e.target === h)?.targetPort).toBe('hin'); expect(d.edges.find((e) => e.source === h)?.sourcePort).toBe('hout');
  });
  it('relier à une entrée déjà prise ajoute un mélangeur, puis s\'en sert', () => {
    const d = sheet('eau'), f = newNode(d, 'feed', 0, 0), r = addAfter(d, f.id, 'cstr')!, s = addAfter(d, r, 'splitter')!;
    const { mixer } = join(d, s, 'out2', r, 'in');
    expect(mixer).not.toBeNull(); expect(d.edges.filter((e) => e.target === mixer).map((e) => e.source).sort()).toEqual([f.id, s].sort());
    const g = newNode(d, 'feed', 0, 300); expect(join(d, g.id, 'out', r, 'in').mixer).toBe(mixer);
    expect(d.nodes.filter((n) => n.type === 'mixer')).toHaveLength(1);
    closeOutlets(d); const res = solveSteady(d); expect(res.converged).toBe(true); expect(res.balance.errM).toBeLessThan(1e-6);
  });
  it('ranger : aucun chevauchement, de gauche à droite hors recyclage, mêmes résultats', () => {
    for (const p of PRESETS) {
      const d = structuredClone(p.flowsheet), a = solveSteady(d); arrange(d);
      const s = d.nodes.map((n) => `${n.position.x},${n.position.y}`); expect(new Set(s).size, p.title).toBe(s.length);
      for (const n of d.nodes) for (const m of d.nodes) if (n !== m && n.position.x === m.position.x) expect(Math.abs(n.position.y - m.position.y), p.title).toBeGreaterThanOrEqual(150);
      const back = d.edges.filter((e) => nodeOf(d, e.target)!.position.x <= nodeOf(d, e.source)!.position.x); expect(back.length, p.title).toBe(a.cycles.length);
      expect(solveSteady(d).balance).toEqual(a.balance);
    }
  });
  it('une réaction type amène ses composés, sans doublon', () => {
    const d = sheet('eau'); addReaction(d, 'esterification'); addReaction(d, 'esterification');
    expect(d.reactions).toHaveLength(1); expect(d.compounds.map((c) => c.id).sort()).toEqual(['acetate_ethyle', 'acide_acetique', 'eau', 'ethanol']);
  });
});

describe('conseils', () => {
  it('guident de la page vide au procédé complet, chaque correction levant son conseil', () => {
    const d = blank('Essai'); expect(keys(d)).toEqual(['composes']);
    addReaction(d, 'esterification'); expect(keys(d)).toEqual(['vide']);
    const r = newNode(d, 'cstr', 300, 0, { V: 5, P: 3e5, mode: 'isotherme', Tset: 353.15, phase: 'L' });
    expect(keys(d)).toEqual([`in-${r.id}-in`, 'sorties']); fix(d, `in-${r.id}-in`);
    // L'alimentation ajoutée ne contient qu'un composé : la réaction ne peut pas démarrer
    const k = 'reactif-esterification'; expect(keys(d)).toContain(k); fix(d, k); expect(keys(d)).not.toContain(k);
    fix(d, 'sorties'); expect(keys(d)).toEqual([]);
    const res = solveSteady(d); expect(res.nodes[r.id].metrics.find((m) => m.key === 'X')!.value).toBeGreaterThan(0.1);
    expect(steps(d, advise(d, res))).toEqual({ 1: 'fait', 2: 'fait', 3: 'fait', 4: 'fait' });
  });
  it('signalent un débit nul, une réaction non équilibrée, une alimentation isolée', () => {
    const d = sheet('eau', 'ethanol'), f = newNode(d, 'feed', 0, 0, { flows: { eau: 0 } });
    d.compounds.push(customCompound('x', 'X')); d.reactions.push({ id: 'r', name: 'Fausse', stoich: { ethanol: -1, eau: 1 }, dHr: 0, phase: 'L', kinetics: { type: 'puissance', k0: 1, Ea: 0, orders: { ethanol: 1 } } });
    expect(keys(d)).toEqual(expect.arrayContaining(['rx-r', `out-${f.id}`, `debit-${f.id}`]));
    newNode(d, 'cstr', 300, 0); expect(advise(d, null).find((a) => a.key === `out-${f.id}`)?.fix?.label).toMatch(/Relier/); fix(d, `out-${f.id}`); expect(d.edges).toHaveLength(1);
  });
  it('ne trouvent rien à redire au montage des scénarios du parcours', () => {
    for (const p of PRESETS) expect(advise(p.flowsheet, null).filter((a) => a.blocking).map((a) => a.text), p.title).toEqual([]);
  });
});
