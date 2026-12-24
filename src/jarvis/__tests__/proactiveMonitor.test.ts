import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../engine/presets';
import type { Flowsheet } from '../../engine/schema';
import { DynamicSim } from '../../engine/solverDynamic';
import { solveSteady } from '../../engine/solverSteady';
import { findFix } from '../corrections';
import { patched } from '../params';
import { detect, ProactiveMonitor, ThermalTrend, type Signal } from '../proactiveMonitor';
import { speakable } from '../voiceIO';

const sig = (over: Partial<Signal> = {}): Signal => ({ unitId: 'C1', type: 'ENGORGEMENT', level: 'attention', message: 'm', value: 1, on: 0.85, off: 0.8, ...over });
const preset = (id: string) => structuredClone(PRESETS.find((p) => p.id === id)!.flowsheet);
const solve = async (fs: Flowsheet) => solveSteady(fs);

describe('anti-répétition', () => {
  it('ne montre qu\'une fois une alerte qui dure', () => {
    const m = new ProactiveMonitor(); let shown = 0;
    for (let t = 0; t < 120_000; t += 500) if (m.update([sig()], t)) { shown++; m.dismiss(); }
    expect(shown).toBe(1);
  });
  it('hystérésis : entre les deux seuils, ni nouvelle alerte ni réarmement', () => {
    const m = new ProactiveMonitor(); m.update([sig()], 0); m.dismiss();
    for (let t = 1000; t < 60_000; t += 1000) expect(m.update([sig({ value: t % 2000 ? 0.82 : 0.9 })], t)).toBeNull();
    // Calme trop bref, puis assez long
    m.update([sig({ value: 0.5 })], 60_000); m.update([sig({ value: 0.5 })], 61_000); expect(m.update([sig()], 61_500)).toBeNull();
    m.update([sig({ value: 0.5 })], 62_000); m.update([sig({ value: 0.5 })], 66_000); expect(m.update([sig()], 66_500)).not.toBeNull();
  });
  it('délai minimal : réarmée trop tôt, l\'alerte attend la fin du délai', () => {
    const m = new ProactiveMonitor({ cooldownMs: 25_000 }); m.update([sig()], 0); m.dismiss();
    m.update([], 1000); m.update([], 5000);
    expect(m.update([sig()], 10_000)).toBeNull(); expect(m.update([sig()], 24_999)).toBeNull(); expect(m.update([sig()], 25_000)).not.toBeNull();
  });
  it('une seule alerte à la fois, sans doublon, la plus grave d\'abord', () => {
    const m = new ProactiveMonitor(), a = sig({ unitId: 'A' }), b = sig({ unitId: 'B', level: 'critique' }), c = sig({ unitId: 'C' });
    expect(m.update([a, b, c], 0)?.unitId).toBe('B'); expect(m.waiting).toBe(2); m.update([a, b, c], 100); expect(m.waiting).toBe(2);
    expect(m.dismiss()?.unitId).toBe('A'); expect(m.dismiss()?.unitId).toBe('C'); expect(m.dismiss()).toBeNull();
  });
  it('une critique passe devant, une aggravation ignore le délai, une alerte levée disparaît', () => {
    const m = new ProactiveMonitor(), a = sig({ unitId: 'A' });
    m.update([a], 0); expect(m.update([a, sig({ unitId: 'B', level: 'critique' })], 1000)?.unitId).toBe('B'); expect(m.dismiss()?.unitId).toBe('A'); m.dismiss();
    expect(m.update([{ ...a, level: 'critique' }], 2000)?.level).toBe('critique'); expect(m.update([], 3000)).toBeNull(); expect(m.waiting).toBe(0);
  });
});

describe('signaux tirés du solveur', () => {
  it('scénarios sans alerte : silence', () => { for (const id of ['hx', 'cstr', 'cascade', 'flash', 'distillation', 'boucle']) { const fs = preset(id), m = new ProactiveMonitor(); expect(m.update(detect(fs, solveSteady(fs)), 0), id).toBeNull(); } });
  it('dynamique : pas de fausse alerte de bilan ni de dérive près du régime permanent', () => {
    for (const id of ['cstr', 'boucle', 'cascade']) { const fs = preset(id), sim = new DynamicSim(fs, 'permanent'), tr = new ThermalTrend(), h = sim.info().horizon; for (let i = 0; i < 20; i++) { const r = sim.step(h / 100); expect(detect(fs, r, tr.update(r), h).filter((s) => s.value >= s.on), id).toEqual([]); } }
  });
  it('panne de refroidissement : la dérive est annoncée avant l\'emballement', () => {
    const fs = patched(preset('polymerisation'), [{ unitId: 'R1', paramKey: 'tFail', value: 3600, unit: 's' }]), sim = new DynamicSim(fs, 'permanent'), tr = new ThermalTrend(), h = sim.info().horizon;
    let drift: number | null = null, run: number | null = null;
    for (let i = 0; i < 400 && run === null; i++) { const r = sim.step(h / 400), s = detect(fs, r, tr.update(r), h); if (s.some((x) => x.type === 'EMBALLEMENT')) run = r.time!; else if (drift === null && s.some((x) => x.type === 'DERIVE_THERMIQUE' && x.value >= x.on)) drift = r.time!; }
    expect(run).not.toBeNull(); expect(drift).not.toBeNull(); expect(drift!).toBeLessThan(run!);
  });
});

describe('corrections', () => {
  it.each([['distillation', 'C1', 'R', 5, 'ENGORGEMENT'], ['boucle', 'P1', 'purge', 0, 'ACCUMULATION']] as const)('%s : la correction proposée lève vraiment l\'alerte', async (id, unitId, paramKey, value, type) => {
    const fs = patched(preset(id), [{ unitId, paramKey, value }]), before = structuredClone(fs), s = detect(fs, solveSteady(fs)).find((x) => x.type === type)!;
    expect(s).toBeTruthy();
    const fix = await findFix(fs, s, solve);
    expect(fix, type).not.toBeNull(); expect(fs).toEqual(before); expect(fix!.label).toMatch(/^(Augmenter|Réduire) « .+ » de .+ à .+/);
    expect(solveSteady(patched(fs, [fix!.input])).alerts.filter((a) => a.code === type)).toEqual([]);
  });
  it('rien n\'est proposé quand aucune action connue ne convient', async () => { const fs = preset('hx'); expect(await findFix(fs, sig({ unitId: 'E1', type: 'INVERSION' }), solve)).toBeNull(); expect(await findFix(fs, sig({ unitId: null, type: 'BILAN' }), solve)).toBeNull(); });
});

it('texte prononcé : unités et exposants en toutes lettres, chiffres intacts', () => {
  expect(speakable('Purge : 5\u202f% → 10\u202f%. Débit : 12,5\u202fkg/h')).toBe('Purge : 5 % passe à 10 %. Débit : 12,5 kilogrammes par heure');
  expect(speakable('écart 2,03·10⁻¹¹, T 312,9\u202f°C, R-101')).toBe('écart 2,03 fois 10 puissance moins 11, T 312,9 degrés, R-101');
});
