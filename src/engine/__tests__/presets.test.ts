import { describe, expect, it } from 'vitest';
import { PRESETS } from '../presets';
import { FlowsheetSchema } from '../schema';
import { solveSteady } from '../solverSteady';

describe('parcours guidé', () => {
  it.each(PRESETS.map((p) => [p.title, p] as const))('%s : valide, convergé, bilans < 1e-6', (_t, p) => {
    expect(FlowsheetSchema.safeParse(JSON.parse(JSON.stringify(p.flowsheet))).success).toBe(true);
    const t0 = performance.now(), r = solveSteady(p.flowsheet), dt = performance.now() - t0;
    const show = Object.entries(r.nodes).map(([k, n]) => `${k}: ${n.metrics.map((m) => `${m.key}=${m.value.toPrecision(4)}`).join(' ')} | ${n.alerts.map((a) => a.code).join()}`);
    if (process.env.VERBOSE) console.log(p.title, `${dt.toFixed(0)} ms, ${r.iterations} it`, r.balance, '\n' + show.join('\n'));
    expect(r.converged).toBe(true);
    expect(r.balance.errM).toBeLessThan(1e-6); expect(r.balance.errH).toBeLessThan(1e-6);
    for (const [id, n] of Object.entries(r.nodes)) { expect(n.errM, id).toBeLessThan(1e-6); expect(n.errH, id).toBeLessThan(1e-6); }
    expect(r.alerts.filter((a) => a.code === 'ERREUR')).toEqual([]);
  });
});
