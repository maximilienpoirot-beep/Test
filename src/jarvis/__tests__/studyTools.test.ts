import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PRESETS } from '../../engine/presets';
import { solveSteady } from '../../engine/solverSteady';

vi.mock('../../store/engine', () => import('./engineMock'));
const { useApp } = await import('../../store');
const { useStudy } = await import('../../store/study');
const { outputs } = await import('../../study/outputs');
const { clearUndo, runTool, undoDepth } = await import('../tools');
const { unverified } = await import('../numbers');

const app = () => useApp.getState(), study = () => useStudy.getState();
async function open(id: string) { const p = PRESETS.find((x) => x.id === id)!; app().load(p.flowsheet, id); await app().settle(); clearUndo(); }
const run = async (name: string, input: unknown) => { const o = await runTool(name, input); if (o.status !== 'ok') throw new Error(o.say); return o; };
beforeEach(async () => { study().close(); await open('cstr'); });

describe('objectif et balayage par le copilote', () => {
  it('volume pour 90 % de conversion : vérifié par le moteur, sans toucher au procédé, fenêtre prête', async () => {
    const before = structuredClone(app().fs), o = await run('find_value_for_target', { unitId: 'R1', paramKey: 'V', output: 'conversion', target: 90, unit: '%' });
    expect(app().fs).toEqual(before); expect(undoDepth()).toBe(0);
    const hit = study().search!.s.hits[0], fs = structuredClone(before); fs.nodes.find((n) => n.id === 'R1')!.params.V = hit.x;
    expect(solveSteady(fs).nodes.R1.metrics.find((m) => m.key === 'X')!.value).toBeCloseTo(0.9, 6);
    expect(o.say).toMatch(/2,599/); expect(unverified(o.say, [JSON.stringify(o.data)])).toEqual([]);
    expect(study().open).toBe(false); await study().show(); expect(study()).toMatchObject({ open: true, tab: 'objectif', nodeId: 'R1', key: 'V', goal: 0.9 }); expect(study().search).not.toBeNull();
    // « Appliquer » règle la valeur trouvée, et s'annule
    study().use(hit.x); expect(app().fs.nodes.find((n) => n.id === 'R1')!.params.V).toBe(hit.x); app().undo(); expect(app().fs.nodes).toEqual(before.nodes);
  });
  it('objectif impossible, unité ou résultat inconnus : dit pourquoi', async () => {
    const o = await run('find_value_for_target', { unitId: 'R1', paramKey: 'V', output: 'conversion', target: 99.9999, unit: '%' }); expect(o.say).toMatch(/pas atteint/); expect(o.data).toMatchObject({ nonAtteint: true });
    for (const [i, re] of [[{ output: 'conversion', unit: 'bar' }, /unité/], [{ output: 'licorne' }, /ne trouve pas/], [{ output: 'conversion', min: 3, max: 1, rangeUnit: 'm3' }, /plus grande/], [{ output: 'conversion', paramKey: 'zz' }, /pas de réglage/]] as const) {
      const r = await runTool('find_value_for_target', { unitId: 'R1', paramKey: 'V', target: 90, ...i }); expect(r.status).toBe('erreur'); expect(r.say).toMatch(re);
    }
  });
  it('nombre de plateaux : annonce les deux entiers qui encadrent l\'objectif', async () => {
    await open('distillation'); const o = await run('find_value_for_target', { unitId: 'C1', paramKey: 'N', output: 'pureté du distillat', target: 93, unit: '%', min: 8, max: 40 }); expect(o.say).toMatch(/nombre entier/);
  });
  it('balayage : ouvre les courbes demandées, chiffres tous issus du moteur', async () => {
    const o = await run('sweep_unit_param', { unitId: 'R1', paramKey: 'V', outputs: ['conversion'], min: 1, max: 3, rangeUnit: 'm3', showCurve: true });
    expect(o.data.points).toHaveLength(11); expect(study()).toMatchObject({ open: true, tab: 'varier', range: { min: 1, max: 3 } }); expect(study().outs).toHaveLength(1);
    expect(outputs(app().fs, solveSteady(app().fs)).some((x) => x.id === study().outs[0])).toBe(true); expect(unverified(o.say, [JSON.stringify(o.data)])).toEqual([]);
  });
  it('revenir à une version retenue ne concerne que le procédé d\'où elle vient', async () => {
    const v0 = app().fs.nodes; study().keep(); const v = study().versions[0]; app().edit((d) => { d.nodes.find((n) => n.id === 'R1')!.params.V = 3; });
    await open('hx'); const hx = app().fs; study().restore(v); expect(app().fs).toBe(hx);
    await open('cstr'); app().edit((d) => { d.nodes.find((n) => n.id === 'R1')!.params.V = 3; }); study().restore(v); expect(app().fs.nodes).toEqual(v0); app().undo(); expect(app().fs.nodes.find((n) => n.id === 'R1')!.params.V).toBe(3);
  });
});
