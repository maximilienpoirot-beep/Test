import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../engine/presets';
import { parseCommand, type Call } from '../localParser';
import { SCHEMAS } from '../toolSchemas';

const fs = (id: string) => PRESETS.find((p) => p.id === id)!.flowsheet;
const one = (text: string, id = 'boucle', selected?: string): Call | null => {
  const p = parseCommand(text, { fs: fs(id), selected });
  if (p.kind !== 'calls') return null;
  // Tout appel produit respecte le contrat de l'outil
  for (const c of p.calls) expect(SCHEMAS[c.name].safeParse(c.input).success).toBe(true);
  return p.calls[0];
};
const rejected = (text: string, id = 'boucle') => { const p = parseCommand(text, { fs: fs(id) }); expect(p.kind, text).toBe('unknown'); return p.kind === 'unknown' ? (p.reason ?? '') : ''; };

describe('parseur local français', () => {
  it.each([
    ['Mode hologramme', { enabled: true }], ['active l\'hologramme', { enabled: true }], ['Quitte le mode hologramme', { enabled: false }], ['mode atelier', { enabled: false }], ['Reviens à l’atelier clair', { enabled: false }],
  ])('affichage : %s', (t, input) => expect(one(t)).toEqual({ name: 'toggle_hologram_mode', input }));
  it.each([['vue 3D', '3d'], ['affiche la vue PFD', 'pfd'], ['Vue scindée', 'split'], ['montre le schéma', 'pfd'], ['vue en 3D', '3d']])('vue : %s', (t, mode) => expect(one(t)).toEqual({ name: 'set_view_mode', input: { mode } }));

  it.each([['Zoom sur R-101', 'boucle', 'R1'], ['zoom sur le réacteur', 'cstr', 'R1'], ['Centre-toi sur la colonne', 'distillation', 'C1'], ['montre-moi le balon', 'flash', 'B1'], ['zoom sur c 601', 'distillation', 'C1'], ['va sur l\'échangeur', 'hx', 'E1'], ['zoom sur la purge', 'boucle', 'P1']])('caméra : %s', (t, id, unitId) =>
    expect(one(t, id)).toEqual({ name: 'focus_camera_on_unit', input: { unitId } }));
  it('vue d\'ensemble', () => expect(one('vue d\'ensemble')).toEqual({ name: 'focus_camera_on_unit', input: { unitId: null } }));

  it.each([
    ['Passe la purge à 10 %', 'boucle', { unitId: 'P1', paramKey: 'purge', value: 10, unit: '%' }],
    ['passe la purge à dix pour cent', 'boucle', { unitId: 'P1', paramKey: 'purge', value: 10, unit: '%' }],
    ['Règle le taux de reflux à 2,5', 'distillation', { unitId: 'C1', paramKey: 'R', value: 2.5 }],
    ['mets la température du caloporteur à 15 °C', 'cstr', { unitId: 'R1', paramKey: 'Tc', value: 15, unit: '°c' }],
    ['fixe la pression du ballon à 2 bar', 'flash', { unitId: 'B1', paramKey: 'P', value: 2, unit: 'bar' }],
    ['mets le volume du réacteur à 800 litres', 'cstr', { unitId: 'R1', paramKey: 'V', value: 800, unit: 'litres' }],
    ['passe l\'échangeur en co-courant', 'hx', { unitId: 'E1', paramKey: 'config', value: 'co' }],
  ])('réglage : %s', (t, id, input) => expect(one(t, id)).toEqual({ name: 'update_unit_param', input }));

  it.each(['Gibbs, passe la purge à 10 %', 'Dis Gibbs, passe la purge à 10 %', 'ok gibs passe la purge à 10 %'])('appel par son nom, même mal transcrit : %s', (t) => expect(one(t)).toEqual(one('passe la purge à 10 %')));
  it('variation relative : calculée sur la valeur actuelle, en SI', () => {
    const up = one('Augmente le reflux de 10 %', 'distillation'), down = one('baisse la pression du ballon de 0,2 bar', 'flash'), T = one('monte la température du caloporteur de 5 degrés', 'cstr');
    expect(up?.name === 'update_unit_param' && up.input.value).toBeCloseTo(2 * 1.1, 10);
    const P = Number(fs('flash').nodes.find((n) => n.id === 'B1')!.params.P);
    expect(down?.name === 'update_unit_param' && down.input.value).toBeCloseTo(P - 2e4, 4);
    const Tc = Number(fs('cstr').nodes.find((n) => n.id === 'R1')!.params.Tc);
    expect(T?.name === 'update_unit_param' && T.input).toEqual({ unitId: 'R1', paramKey: 'Tc', value: Tc + 5, unit: 'SI' });
  });

  it.each([
    ['Lance la simulation', { mode: 'dynamic', running: true }], ['pause', { running: false }], ['Mets en pause', { running: false }], ['Reset la simulation', { reset: true }], ['Réinitialise la simulation', { reset: true }], ['régime permanent', { mode: 'steady' }],
  ])('simulation : %s', (t, input) => expect(one(t)).toEqual({ name: 'set_simulation_mode', input }));
  it('traceur, bilan, annulation, inspection, scénario', () => {
    expect(one('Injecte un traceur')).toEqual({ name: 'run_rtd_pulse', input: {} });
    expect(one('injecte un traceur dans le réacteur', 'cstr')).toEqual({ name: 'run_rtd_pulse', input: { unitId: 'R1' } });
    expect(one('Quel est le bilan ?')).toEqual({ name: 'get_simulation_report', input: {} });
    for (const t of ['Annule', 'annule la dernière action', 'reviens en arrière']) expect(one(t)).toEqual({ name: 'undo_last_jarvis_action', input: {} });
    expect(one('inspecte la colonne', 'distillation')).toEqual({ name: 'inspect_unit', input: { unitId: 'C1' } });
    expect(one('charge le scénario 6')).toEqual({ name: 'switch_preset', input: { presetId: 'distillation' } });
    expect(parseCommand('confirme', { fs: fs('hx') })).toEqual({ kind: 'reply', answer: 'oui' });
  });
  it('comparaisons', () => {
    expect(one('compare avec le co-courant', 'hx')?.input).toEqual({ label: 'co-courant', patches: [{ unitId: 'E1', paramKey: 'config', value: 'co' }] });
    const p = parseCommand('compare la purge à 0 % et 10 %', { fs: fs('boucle') });
    expect(p.kind === 'calls' && p.calls.map((c) => c.name === 'compare_scenarios' && c.input.patches[0].value)).toEqual([0, 10]);
  });

  it.each([
    ['Quel volume pour 90 % de conversion ?', 'cstr', { unitId: 'R1', paramKey: 'V', output: 'conversion', target: 90, unit: '%' }],
    ['quel volume du réacteur faut-il pour atteindre 90 pour cent de conversion', 'cstr', { unitId: 'R1', paramKey: 'V', output: 'conversion', target: 90, unit: '%' }],
    ['Trouve le volume pour une conversion de 85 %', 'cstr', { unitId: 'R1', paramKey: 'V', output: 'conversion', target: 85, unit: '%' }],
    ['Combien de plateaux pour une pureté du distillat de 95 % ?', 'distillation', { unitId: 'C1', paramKey: 'N', output: 'purete du distillat', target: 95, unit: '%' }],
    ['quel taux de reflux donne 95 % de pureté du distillat', 'distillation', { unitId: 'C1', paramKey: 'R', output: 'purete du distillat', target: 95, unit: '%' }],
  ])('objectif : %s', (t, id, input) => expect(one(t, id)).toEqual({ name: 'find_value_for_target', input }));
  it.each([
    ['Fais varier le volume de 1 à 3 m³', 'cstr', { unitId: 'R1', paramKey: 'V', min: 1, max: 3, rangeUnit: 'm3', showCurve: true }],
    ['fais varier la purge entre 2 % et 20 %', 'boucle', { unitId: 'P1', paramKey: 'purge', min: 2, max: 20, rangeUnit: '%', showCurve: true }],
    ['fais varier le reflux', 'distillation', { unitId: 'C1', paramKey: 'R', showCurve: true }],
    ['Trace la conversion en fonction du volume', 'cstr', { unitId: 'R1', paramKey: 'V', outputs: ['conversion'], showCurve: true }],
  ])('balayage : %s', (t, id, input) => expect(one(t, id)).toEqual({ name: 'sweep_unit_param', input }));

  it('rejette ce qui est ambigu ou hors de portée, avec une raison', () => {
    expect(rejected('augmente la température du caloporteur de 10 %', 'cstr')).toMatch(/degrés/);
    expect(rejected('passe la pression à 3 bar')).toMatch(/Plusieurs/);
    expect(rejected('passe la purge à 10 bar')).toMatch(/unité/);
    expect(rejected('zoom sur la turbine')).toMatch(/turbine/);
    expect(rejected('zoom sur l\'alimentation', 'hx')).toMatch(/Plusieurs/);
    expect(rejected('passe la purge à 10 % puis lance la simulation')).toMatch(/une commande/i);
    for (const t of ['Pourquoi le réacteur chauffe-t-il autant ?', 'Comment réduire le bilan énergétique de l\'installation ?', 'raconte-moi une blague', '', 'purge', 'passe à 10 %']) rejected(t);
  });
  it('l\'équipement sélectionné départage les homonymes', () => {
    rejected('passe la température à 40 °C', 'hx');
    const c = one('passe la température à 40 °C', 'hx', fs('hx').nodes.filter((n) => n.type === 'feed')[1].id);
    expect(c?.name === 'update_unit_param' && c.input.unitId).toBe(fs('hx').nodes.filter((n) => n.type === 'feed')[1].id);
  });
});
