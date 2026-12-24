import { describe, expect, it } from 'vitest';
import { classify, HandEngine, TUNING, type Gesture, type HandAction, type Pt } from '../gestures';

/** Main schématique, paume vers la caméra : poignet en bas, quatre doigts levés ou repliés */
function hand(g: Exclude<Gesture, 'aucun'>, cx = 0.5, cy = 0.5): Pt[] {
  const p: Pt[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0 })), up = { index: [1, 0, 0, 0], main: [1, 1, 1, 1], pincement: [1, 1, 1, 1], poing: [0, 0, 0, 0] }[g];
  p[0] = { x: 0, y: 0.1 }; [1, 2, 3, 4].forEach((i) => { p[i] = { x: -0.03 * i, y: 0.1 - 0.03 * i }; });
  up.forEach((on, f) => { const x = -0.06 + 0.04 * f, b = 5 + 4 * f; [0, 1, 2, 3].forEach((j) => { p[b + j] = { x, y: on ? -0.1 - 0.05 * j : [-0.1, -0.14, -0.1, -0.06][j] }; }); });
  if (g === 'poing') p[4] = { x: -0.04, y: -0.07 };
  if (g === 'pincement') { p[8] = { x: -0.15, y: -0.19 }; p[4] = { x: -0.15, y: -0.17 }; }
  return p.map((q) => ({ x: q.x + cx, y: q.y + cy }));
}
/** Déroule `ms` millisecondes à 25 images par seconde */
function play(e: HandEngine, from: number, ms: number, at: (t: number) => Pt[] | null, score = 0.95) { const out: (HandAction & { t: number })[] = []; for (let t = 0; t <= ms; t += 40) out.push(...e.update(at(t), score, from + t).map((a) => ({ ...a, t }))); return out; }

it('classe les quatre gestes, sans confondre poing et pincement', () => { for (const g of ['index', 'main', 'pincement', 'poing'] as const) expect(classify(hand(g)), g).toBe(g); });
describe('stabilisation', () => {
  it('main immobile ou tremblante : aucun mouvement', () => { expect(play(new HandEngine(() => null), 0, 2000, (t) => hand('main', 0.5 + (t % 80 ? 0.004 : -0.004)))).toEqual([]); });
  it('main ouverte déplacée : orbite dans le sens du geste, sans saut', () => {
    const a = play(new HandEngine(() => null), 0, 1500, (t) => hand('main', 0.4 + (0.2 * t) / 1500));
    expect(a.length).toBeGreaterThan(10); expect(a.every((x) => x.kind === 'orbite' && x.azimuth < 0 && Math.abs(x.azimuth) < 0.08)).toBe(true);
  });
  it('pincement monté : rapprochement ; descendu : éloignement', () => { for (const s of [-1, 1]) { const a = play(new HandEngine(() => null), 0, 1200, (t) => hand('pincement', 0.5, 0.5 + (s * 0.2 * t) / 1200)); expect(a.length).toBeGreaterThan(5); expect(a.every((x) => x.kind === 'zoom' && Math.sign(x.fraction) === -s)).toBe(true); } });
  it('poing : un seul recentrage, après 500 ms, puis plus rien tant qu\'il est tenu', () => { const a = play(new HandEngine(() => null), 0, 5000, () => hand('poing')); expect(a.map((x) => x.kind)).toEqual(['recentrage']); expect(a[0].t).toBeGreaterThanOrEqual(TUNING.fistMs); });
  it('geste trop bref ou détection peu sûre : ignorés', () => {
    const e = new HandEngine(() => null); play(e, 0, 1000, () => hand('main')); expect(play(e, 1040, 80, () => hand('poing'))).toEqual([]);
    expect(play(new HandEngine(() => 'R1'), 0, 3000, () => hand('index'), 0.4)).toEqual([]);
  });
});
describe('index', () => {
  it('curseur après 400 ms, un seul choix par visée, effacé quand la main disparaît', () => {
    const e = new HandEngine(() => 'R1'), a = play(e, 0, 5000, () => hand('index')), pick = a.filter((x) => x.kind === 'choix');
    expect(a[0].kind).toBe('curseur'); expect(a[0].t).toBeGreaterThanOrEqual(TUNING.indexMs); expect(pick).toHaveLength(1); expect(pick[0].t).toBeGreaterThanOrEqual(TUNING.indexMs + TUNING.dwellMs);
    expect(play(e, 5040, 1000, () => null).map((x) => x.kind)).toEqual(['curseur-off']);
  });
  it('la caméra qui bouge sous un doigt immobile ne déclenche pas un autre choix', () => {
    let id = 'R1'; const e = new HandEngine(() => id); expect(play(e, 0, 1500, () => hand('index')).filter((x) => x.kind === 'choix')).toHaveLength(1);
    id = 'E1'; expect(play(e, 1540, 4000, () => hand('index')).filter((x) => x.kind === 'choix')).toEqual([]);
    expect(play(e, 5600, 1500, () => hand('index', 0.65)).filter((x) => x.kind === 'choix')).toMatchObject([{ id: 'E1' }]);
  });
});
