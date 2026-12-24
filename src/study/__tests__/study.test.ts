import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../engine/presets';
import type { Flowsheet, SimulationResult } from '../../engine/schema';
import { solveSteady } from '../../engine/solverSteady';
import { compare, gap } from '../compare';
import { outputs, read, usable } from '../outputs';
import { valueOf, variables, withValue, type Target } from '../params';
import { defaultRange, grid, seek, sweep, zones } from '../sweep';

const solve = async (fs: Flowsheet) => solveSteady(fs);
const preset = (id: string) => structuredClone(PRESETS.find((p) => p.id === id)!.flowsheet);
const pick = (fs: Flowsheet, node: string, key: string) => variables(fs, fs.nodes.find((n) => n.id === node)!).find((t) => t.key === key)!;
const out = (fs: Flowsheet, node: string, key: string) => outputs(fs, solveSteady(fs)).find((o) => o.id.startsWith(`${node}|r|${key}|`))!;
/** Moteur factice : le résultat suit une fonction connue du réglage */
const fs0 = preset('cstr'), V = pick(fs0, 'R1', 'V'), Y = 'R1|r|X|y';
const fake = (f: (x: number) => number, t: Target = V) => async (fs: Flowsheet) => {
  const x = valueOf(fs.nodes.find((n) => n.id === 'R1')!, t), y = f(x);
  return { converged: Number.isFinite(y), alerts: [], nodes: { R1: { metrics: [{ key: 'X', label: 'y', value: y, dim: 'none' }] } } } as unknown as SimulationResult;
};
const find = (f: (x: number) => number, goal: number, min: number, max: number) => seek(fs0, 'R1', V, Y, goal, { min, max }, fake(f));

describe('grandeurs et réglages', () => {
  it('toute grandeur proposée se relit, et tout réglage proposé peut être changé, dans chaque scénario', async () => {
    for (const p of PRESETS) {
      const fs = p.flowsheet, r = solveSteady(fs), list = outputs(fs, r);
      expect(usable(r)).toBe(true); expect(new Set(list.map((o) => o.id)).size).toBe(list.length);
      for (const o of list) expect(Number.isFinite(read(fs, r, o.id)), `${p.id} ${o.id}`).toBe(true);
      for (const n of fs.nodes) for (const t of variables(fs, n)) {
        const v = valueOf(n, t), g = defaultRange(t, v), w = defaultRange(t, v, true);
        for (const q of [g, w]) { expect(q.max, `${p.id} ${n.id} ${t.key}`).toBeGreaterThan(q.min); expect(q.min).toBeGreaterThanOrEqual(t.min ?? -Infinity); expect(q.max).toBeLessThanOrEqual(t.max ?? Infinity); expect(v).toBeGreaterThanOrEqual(q.min); expect(v).toBeLessThanOrEqual(q.max); }
        expect(valueOf(withValue(fs, n.id, t, g.max).nodes.find((x) => x.id === n.id)!, t)).toBeCloseTo(g.max, 9);
      }
    }
  });
  it('un résultat non convergé ne donne aucun chiffre', () => {
    const fs = preset('boucle'); fs.nodes.find((n) => n.type === 'splitter')!.params.purge = 0;
    const r = solveSteady(fs); expect(usable(r)).toBe(false); expect(read(fs, r, outputs(preset('boucle'), solveSteady(preset('boucle')))[0].id)).toBeNaN();
  });
  it('comptages : valeurs entières seulement', () => {
    expect(grid({ min: 2, max: 8 }, 21, true)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    const g = grid({ min: 1, max: 80 }, 11, true); expect(g.every(Number.isInteger)).toBe(true); expect([g[0], g[g.length - 1]]).toEqual([1, 80]);
    const l = grid({ min: 0.1, max: 10 }, 3, false, true); expect(l[1]).toBeCloseTo(1, 12);
  });
});

describe('balayage', () => {
  it('chaque point est le calcul du moteur, et le procédé d\'origine ne change pas', async () => {
    const fs = preset('cstr'), before = JSON.stringify(fs), o = out(fs, 'R1', 'X'), pts = await sweep(fs, 'R1', V, [0.5, 1, 2], solve);
    expect(JSON.stringify(fs)).toBe(before);
    for (const p of pts) { const d = structuredClone(fs); d.nodes.find((n) => n.id === 'R1')!.params.V = p.x; expect(read(fs, p.r, o.id)).toBe(solveSteady(d).nodes.R1.metrics.find((m) => m.key === 'X')!.value); }
  });
  it('s\'interrompt à la demande', async () => { let n = 0; expect(await sweep(fs0, 'R1', V, [1, 2, 3, 4], fake((x) => x), () => { n++; }, () => n >= 2)).toHaveLength(2); });
  it('repère la purge trop faible comme zone d\'alerte', async () => {
    const fs = preset('boucle'), id = fs.nodes.find((n) => n.type === 'splitter')!.id, pts = await sweep(fs, id, pick(fs, id, 'purge'), [0, 0.05, 0.1], solve), z = zones(pts);
    expect(z.length).toBeGreaterThan(0); expect(z.every((q) => q.from === 0 && q.to === 0)).toBe(true);
  });
});

describe('recherche d\'un objectif', () => {
  it('trouve toutes les solutions, y compris de part et d\'autre d\'un sommet étroit', async () => {
    const s = await find((x) => 1 - (x - 3.3) ** 2, 0.99, 1, 9); expect(s.hits.map((h) => Number(h.x.toFixed(4)))).toEqual([3.2, 3.4]);
    expect((await find((x) => x ** 3, 8, 0.5, 50)).hits.map((h) => Number(h.x.toFixed(5)))).toEqual([2]);
    expect((await find((x) => 1 / (1 + Math.exp(-200 * (x - 4))), 0.5, 1, 9)).hits[0].x).toBeCloseTo(4, 5);
  });
  it('objectif hors d\'atteinte : aucune solution, mais la meilleure valeur obtenue', async () => {
    const s = await find((x) => 0.8 - (x - 3.3) ** 2 / 50, 0.9, 1, 9); expect(s.hits).toEqual([]); expect(s.jump).toBeNull(); expect(s.best!.x).toBeCloseTo(3.3, 1); expect(s.best!.y).toBeLessThan(0.8001);
  });
  it('un saut n\'est pas une solution', async () => {
    const s = await find((x) => (x < 4 ? 0.1 : 0.9), 0.5, 1, 9); expect(s.hits).toEqual([]); expect(s.jump!.min).toBeCloseTo(4, 6); expect(s.jump!.max).toBeCloseTo(4, 6);
  });
  it('un calcul non convergé ne crée pas de solution', async () => {
    const s = await find((x) => (x > 3 && x < 5 ? NaN : x < 4 ? 0 : 1), 0.5, 1, 9); expect(s.hits).toEqual([]);
  });
  it('échangeur : la surface trouvée satisfait la relation efficacité-NUT', async () => {
    const fs = preset('hx'), o = out(fs, 'E1', 'eps'), t = pick(fs, 'E1', 'L'), eps0 = read(fs, solveSteady(fs), o.id), goal = Math.min(0.9, eps0 * 1.15), s = await seek(fs, 'E1', t, o.id, goal, defaultRange(t, valueOf(fs.nodes.find((n) => n.id === 'E1')!, t), true), solve);
    expect(s.hits).toHaveLength(1);
    const check = solveSteady(withValue(fs, 'E1', t, s.hits[0].x)).nodes.E1.metrics, val = (k: string) => check.find((m) => m.key === k)!.value;
    expect(val('eps')).toBeCloseTo(goal, 6);
  });
  it('colonne : nombre de plateaux entier, les deux valeurs qui encadrent l\'objectif', async () => {
    const fs = preset('distillation'), o = out(fs, 'C1', 'xD'), t = pick(fs, 'C1', 'N'), s = await seek(fs, 'C1', t, o.id, 0.93, { min: 8, max: 40 }, solve);
    if (s.hits.length) { expect(s.hits.every((h) => Number.isInteger(h.x))).toBe(true); expect(s.hits[1].x - s.hits[0].x).toBe(1); expect((s.hits[0].y - 0.93) * (s.hits[1].y - 0.93)).toBeLessThan(0); } else expect(s.best).not.toBeNull();
    expect(s.hits.length).toBe(2);
  });
  it('question du cours : quel volume pour 90 % de conversion ?', async () => {
    const fs = preset('cstr'), o = out(fs, 'R1', 'X'), s = await seek(fs, 'R1', V, o.id, 0.9, defaultRange(V, 1.136, true), solve);
    expect(s.hits.length).toBeGreaterThan(0);
    for (const h of s.hits) expect(read(fs, solveSteady(withValue(fs, 'R1', V, h.x)), o.id)).toBeCloseTo(0.9, 6);
  });
});

describe('comparaison', () => {
  it('liste le réglage changé et ses effets ; deux versions identiques n\'ont aucun écart', () => {
    const a = preset('cstr'), b = withValue(a, 'R1', V, 2), ra = solveSteady(a), rb = solveSteady(b), c = compare(a, ra, b, rb);
    expect(c.settings.map((l) => [l.unit, l.label])).toEqual([[a.nodes.find((n) => n.id === 'R1')!.name, V.label]]); expect(c.structure).toEqual([]); expect(c.results.some((l) => l.changed && /Conversion/.test(l.label))).toBe(true);
    const z = compare(a, ra, structuredClone(a), ra); expect(z.settings).toEqual([]); expect(z.structure).toEqual([]); expect(z.results.filter((l) => l.changed)).toEqual([]);
  });
  it('signale un équipement ajouté, une liaison et une réaction modifiées', () => {
    const a = preset('cstr'), b = structuredClone(a), e = b.edges.find((x) => x.source === 'R1')!;
    b.nodes.push({ id: 'v9', type: 'valve', name: 'Vanne neuve', position: { x: 0, y: 0 }, params: {} }); b.edges = b.edges.filter((x) => x !== e); b.reactions[0] = { ...b.reactions[0], dHr: 0 };
    const t = compare(a, solveSteady(a), b, solveSteady(b)).structure.join(' '); expect(t).toMatch(/Seulement dans B : Vanne neuve/); expect(t).toMatch(/liaisons/); expect(t).toMatch(/Réactions différentes/);
  });
  it('écarts dans l\'unité qui a un sens', () => {
    expect(gap(350, 353, 'temperature')).toMatch(/^\+3\sK$/); expect(gap(0.5, 0.54, 'fraction')).toBe('+4 pt'); expect(gap(2, 1, 'volume')).toBe('−50 %'); expect(gap(1, 1, 'volume')).toBe(''); expect(gap(-20000, -60000, 'puissance')).toMatch(/^−40\skW$/);
  });
});
