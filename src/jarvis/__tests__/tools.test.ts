import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PRESETS } from '../../engine/presets';

vi.mock('../../store/engine', () => import('./engineMock'));
const { useApp } = await import('../../store');
const { useScene } = await import('../../store/scene');
const { clearUndo, runTool, undoDepth } = await import('../tools');

const app = () => useApp.getState();
const node = (id: string) => app().fs.nodes.find((n) => n.id === id)!;
async function open(id: string) { const p = PRESETS.find((x) => x.id === id)!; app().load(p.flowsheet, id); await app().settle(); clearUndo(); }
const run = async (name: string, input: unknown = {}, confirmed = false) => { const o = await runTool(name, input, confirmed); if (o.status !== 'ok') throw new Error(`${o.status} : ${o.say}`); return o; };

beforeEach(() => open('boucle'));

describe('validation des entrées', () => {
  it('refuse outil inconnu, champ manquant, champ en trop et drapeau de confirmation glissé dans l\'entrée', async () => {
    for (const [n, i] of [['rm_rf', {}], ['constructor', {}], ['inspect_unit', {}], ['inspect_unit', { unitId: 'R1', x: 1 }], ['switch_preset', { presetId: 'hx', confirmed: true }], ['set_view_mode', { mode: 'plan' }], ['set_simulation_mode', {}], ['compare_scenarios', { label: 'x', patches: [] }]] as const) expect((await runTool(n, i)).status, n).toBe('erreur');
  });
  it('refuse hors bornes, unité inadaptée, équipement et paramètre inconnus, sans rien modifier', async () => {
    const before = structuredClone(app().fs);
    for (const [i, re] of [
      [{ unitId: 'P1', paramKey: 'purge', value: 150, unit: '%' }, /hors des bornes/], [{ unitId: 'P1', paramKey: 'purge', value: -1, unit: '%' }, /hors des bornes/], [{ unitId: 'P1', paramKey: 'purge', value: 5, unit: 'bar' }, /unité/],
      [{ unitId: 'Z9', paramKey: 'purge', value: 5 }, /inconnu/], [{ unitId: 'P1', paramKey: 'toto', value: 5 }, /pas de paramètre/], [{ unitId: 'P1', paramKey: 'purge', value: 'beaucoup' }, /nombre/], [{ unitId: 'R1', paramKey: 'mode', value: 'magique' }, /choix/],
    ] as const) { const o = await runTool('update_unit_param', i); expect(o.status).toBe('erreur'); expect(o.say).toMatch(re); }
    expect(app().fs).toEqual(before); expect(undoDepth()).toBe(0);
  });
});

describe('update_unit_param et annulation', () => {
  it('convertit en SI, recalcule par le moteur et décrit les effets', async () => {
    const o = await run('update_unit_param', { unitId: 'P1', paramKey: 'purge', value: 10, unit: '%' });
    expect(node('P1').params.purge).toBeCloseTo(0.1, 12);
    expect(o.data).toMatchObject({ before: '5\u202f%', after: '10\u202f%', newAlerts: [] });
    expect((o.data.deltaSummary as unknown[]).length).toBeGreaterThan(0);
    const { solveSteady } = await import('../../engine/solverSteady');
    const flow = app().result!.nodes.P1.metrics.find((m) => m.key === 'p')!.value, direct = solveSteady(app().fs).nodes.P1.metrics.find((m) => m.key === 'p')!.value;
    expect(Math.abs(flow / direct - 1)).toBeLessThan(1e-6);
  });
  it('l\'annulation restaure exactement l\'état, même pour un paramètre absent du fichier', async () => {
    const before = structuredClone(app().fs);
    expect('Tmax' in node('B1').params).toBe(false);
    const { fullParams } = await import('../../engine/flowsheet'), D = Number(fullParams(node('B1')).D);
    const absent = !('D' in node('B1').params);
    await run('update_unit_param', { unitId: 'B1', paramKey: 'D', value: D * 1.2, unit: 'm' });
    await run('update_unit_param', { unitId: 'P1', paramKey: 'purge', value: 8, unit: '%' });
    expect(app().fs).not.toEqual(before);
    await run('undo_last_jarvis_action'); await run('undo_last_jarvis_action');
    expect(app().fs).toEqual(before); expect('D' in node('B1').params).toBe(!absent);
    expect((await runTool('undo_last_jarvis_action', {})).status).toBe('erreur');
  });
  it('ne défait pas une modification faite à la main depuis', async () => {
    await run('update_unit_param', { unitId: 'P1', paramKey: 'purge', value: 8, unit: '%' });
    app().setParam('R1', 'V', 1.23);
    await run('undo_last_jarvis_action');
    expect(node('P1').params.purge).toBe(0.05); expect(node('R1').params.V).toBe(1.23);
    await run('update_unit_param', { unitId: 'P1', paramKey: 'purge', value: 8, unit: '%' });
    app().setParam('P1', 'purge', 0.2);
    const o = await runTool('undo_last_jarvis_action', {});
    expect(o.status).toBe('erreur'); expect(node('P1').params.purge).toBe(0.2);
  });
  it('débit d\'alimentation : la composition est conservée', async () => {
    const f = app().fs.nodes.find((n) => n.type === 'feed' && Object.values(n.params.flows as Record<string, number>).filter((x) => x > 0).length > 1) ?? app().fs.nodes.find((n) => n.type === 'feed')!;
    const a = structuredClone(f.params.flows) as Record<string, number>, sum = Object.values(a).reduce((x, y) => x + y, 0);
    await run('update_unit_param', { unitId: f.id, paramKey: 'flows', value: sum * 1.2, unit: 'mol/s' });
    const b = node(f.id).params.flows as Record<string, number>;
    for (const k of Object.keys(a)) expect(b[k]).toBeCloseTo(a[k] * 1.2, 10);
  });
});

describe('garde-fou', () => {
  it('demande une confirmation hors plage nominale, puis s\'exécute une fois confirmée', async () => {
    await open('distillation');
    const before = structuredClone(app().fs), input = { unitId: 'C1', paramKey: 'R', value: 5 }, o = await runTool('update_unit_param', input);
    expect(o).toMatchObject({ status: 'confirmation', requiresConfirmation: true }); expect(app().fs).toEqual(before);
    const done = await run('update_unit_param', input, true);
    expect(node('C1').params.R).toBe(5); expect(JSON.stringify(done.data.newAlerts)).toMatch(/ENGORGEMENT/);
    // La plage reste celle du scénario : on ne s'en éloigne pas par petits pas
    expect((await runTool('update_unit_param', { unitId: 'C1', paramKey: 'R', value: 5.5 })).status).toBe('confirmation');
  });
  it('changer de scénario demande toujours confirmation, et s\'annule', async () => {
    app().setParam('P1', 'purge', 0.07);
    const before = structuredClone(app().fs);
    expect(await runTool('switch_preset', { presetId: 'hx' })).toMatchObject({ requiresConfirmation: true }); expect(app().presetId).toBe('boucle');
    await run('switch_preset', { presetId: 'hx' }, true); expect(app().presetId).toBe('hx');
    await run('undo_last_jarvis_action'); expect(app().fs).toEqual(before); expect(app().presetId).toBe('boucle');
  });
});

describe('compare_scenarios', () => {
  it('ne modifie jamais le store', async () => {
    await open('hx');
    const { fs, result, past, selected } = app(), copy = structuredClone(fs);
    const o = await run('compare_scenarios', { label: 'co-courant', patches: [{ unitId: 'E1', paramKey: 'config', value: 'co' }] });
    expect(app().fs).toBe(fs); expect(app().fs).toEqual(copy); expect(app().result).toBe(result); expect(app().past).toBe(past); expect(app().selected).toBe(selected); expect(undoDepth()).toBe(0);
    const Q = (o.rows ?? []).find((r) => r.label.includes('Puissance échangée'))!, num = (t = '') => Number(t.replace(',', '.').replace(/[^\d.]/g, ''));
    expect(num(Q.after)).toBeLessThan(num(Q.before));
  });
  it('valide les modifications demandées', async () => { expect((await runTool('compare_scenarios', { label: 'x', patches: [{ unitId: 'P1', paramKey: 'purge', value: 200, unit: '%' }] })).status).toBe('erreur'); });
});

describe('lecture et pilotage', () => {
  it('rapport : écarts de bilan, alertes et équipements contraints', async () => {
    await open('litfixe');
    const o = await run('get_simulation_report');
    expect(JSON.stringify(o.data)).toMatch(/POINT_CHAUD/); expect(o.data.equipementsContraints).toMatchObject([{ id: 'R1', etat: 'attention' }]);
  });
  it('inspection : les hypothèses du modèle sont toujours fournies', async () => {
    const o = await run('inspect_unit', { unitId: 'R1' });
    expect((o.data.modelAssumptions as string[]).length).toBeGreaterThan(0); expect(o.rows?.some((r) => r.label === 'Hypothèses du modèle')).toBe(true);
    expect((await run('inspect_stream', { streamId: app().fs.edges[0].id })).data.composition).toBeTruthy();
  });
  it('dynamique, traceur et retour au permanent', async () => {
    await open('cstr');
    await run('set_simulation_mode', { mode: 'dynamic', running: false, speed: 50 }); expect(app().dyn).toMatchObject({ playing: false, speed: 60 });
    await run('undo_last_jarvis_action'); expect(app().dyn).toBeNull();
    const o = await run('run_rtd_pulse', { unitId: 'R1' }); app().pause();
    expect(app().rtd?.length).toBeGreaterThan(0); expect(app().dyn?.tInj).not.toBeNull(); expect(app().selected?.id).toBe('R1'); expect(o.say).toMatch(/Traceur injecté/);
    expect((await runTool('run_rtd_pulse', { unitId: 'R1', tracerAmount: 1e9 })).say).toMatch(/1 % du volume/);
    app().pause(); await run('set_simulation_mode', { mode: 'steady' }); expect(app().dyn).toBeNull();
  });
  it('vue, caméra et hologramme', async () => {
    app().setView('pfd');
    await run('focus_camera_on_unit', { unitId: 'R1' }); expect(app().view).toBe('scinde'); expect(useScene.getState().focus?.id).toBe('R1');
    await run('set_view_mode', { mode: '3d' }); expect(app().view).toBe('usine');
    await run('toggle_hologram_mode', { enabled: true }); expect(useScene.getState().holo).toBe(true);
    await run('undo_last_jarvis_action'); expect(useScene.getState().holo).toBe(false);
  });
});
