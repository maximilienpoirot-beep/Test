import { describe, expect, it } from 'vitest';
import { compounds, LIBRARY } from '../../engine/compounds';
import { RX_LIB } from '../../engine/reactions';
import { FlowsheetSchema } from '../../engine/schema';
import { solveSteady } from '../../engine/solverSteady';
import { advise } from '../advice';
import { addReaction } from '../build';
import { blank, TEMPLATES } from '../templates';

const mains = Object.keys(RX_LIB).filter((id) => id !== 'decomposition_amorceur');
const cases = mains.flatMap((r) => TEMPLATES.map((t) => { const d = blank(`${t.title}, ${r}`); addReaction(d, r); if (r === 'polymerisation_styrene') addReaction(d, 'decomposition_amorceur'); return { d, t, r }; })).filter(({ d, t }) => !t.blocked(d));

describe('modèles de départ', () => {
  it.each(cases.map((c) => [c.d.name, c] as const))('%s : converge, bilans fermés, aucun conseil bloquant', (_n, { d, t }) => {
    t.build(d);
    expect(FlowsheetSchema.safeParse(d).error?.issues).toBeUndefined();
    const r = solveSteady(d), sep = d.nodes.find((n) => n.type === 'flash_vl'), o = sep && r.nodes[sep.id].outlets;
    if (process.env.VERBOSE) console.log(d.name, r.iterations, r.alerts.map((a) => `${a.level[0]}:${a.code}`).join(' '), Object.entries(r.nodes).map(([k, n]) => `${k}[${n.metrics.slice(0, 2).map((m) => `${m.key}=${m.value.toPrecision(3)}`).join(' ')}]`).join(' '), o ? `vap ${o.vap.m.toPrecision(3)} liq ${o.liq.m.toPrecision(3)} T ${o.vap.T.toFixed(0)}` : '');
    expect(r.converged).toBe(true); expect(r.balance.errM).toBeLessThan(1e-6); expect(r.balance.errH).toBeLessThan(1e-6);
    expect(advise(d, r).filter((a) => a.key !== 'sans-reacteur').map((a) => a.text)).toEqual([]);
    if (o) { expect(o.vap.m).toBeGreaterThan(0); expect(o.liq.m).toBeGreaterThan(0); }
    // Le réacteur transforme réellement quelque chose
    const reac = d.nodes.find((n) => n.name === 'Réacteur'); if (reac) expect(r.nodes[reac.id].metrics.find((m) => m.key === 'X')?.value).toBeGreaterThan(0.05);
    const seen = new Set<string>(); for (const n of d.nodes) { const k = `${Math.round(n.position.x / 100)},${Math.round(n.position.y / 70)}`; expect(seen.has(k), `superposition en ${k}`).toBe(false); seen.add(k); }
  });
  it('la colonne se calcule pour tous les couples de composés volatils proposés', () => {
    const v = LIBRARY.filter((c) => c.kind === 'condensable'), t = TEMPLATES.find((q) => q.id === 'distillation')!, bad: string[] = [];
    let n = 0;
    v.forEach((a, i) => v.slice(i + 1).forEach((b) => { const d = blank('x'); d.compounds = compounds(a.id, b.id); if (t.blocked(d)) return; n++; t.build(d); const r = solveSteady(d); if (r.alerts.some((x) => x.level === 'critique')) bad.push(`${a.id}/${b.id}`); }));
    expect(n).toBeGreaterThan(40); expect(bad).toEqual([]);
  });
  it('un modèle inadapté dit pourquoi', () => {
    const d = blank('x'); d.compounds = compounds('eau');
    expect(TEMPLATES.filter((t) => !t.blocked(d)).map((t) => t.id)).toEqual(['echangeur']);
    expect(TEMPLATES.find((t) => t.id === 'boucle')!.blocked(d)).toMatch(/réaction/);
  });
});
