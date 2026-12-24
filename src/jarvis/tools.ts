/**
 * Exécuteurs déterministes des outils du copilote, communs au parseur local et au modèle de langage.
 * Tout chiffre renvoyé sort du moteur (Web Worker). Le résultat d'une action à fort impact est `requiresConfirmation` :
 * seule l'interface peut la relancer avec `confirmed`, ce drapeau n'existe pas dans les schémas.
 */
import { z } from 'zod';
import { fullParams } from '../engine/flowsheet';
import { PRESETS } from '../engine/presets';
import type { Flowsheet, SimulationResult } from '../engine/schema';
import { unitModel } from '../engine/units';
import { useApp, type ViewMode } from '../store';
import { engine } from '../store/engine';
import { SPEEDS } from '../store/history';
import { useScene } from '../store/scene';
import { fmt, show } from '../ui/units';
import { applyTo, describeTarget, findNode, outOfNominal, patched, resolve, showValue, targets, ToolError } from './params';
import { alertDiff, alertText, balance, constrained, diff, nameOf, profileInfo, streamInfo, type Row } from './report';
import { findValue, sweepParam } from './studyTools';
import { SCHEMAS, type ToolInput, type ToolName } from './toolSchemas';

export type Outcome =
  | { status: 'ok'; say: string; data: Record<string, unknown>; rows?: Row[]; undoable?: boolean }
  | { status: 'erreur'; say: string }
  | { status: 'confirmation'; requiresConfirmation: true; say: string; reason: string };
type Ok = Extract<Outcome, { status: 'ok' }>;

/** Pile propre au copilote : chaque entrée ne défait que ce qu'elle a changé */
interface Undo { label: string; revert: () => void | Promise<void> }
const undos: Undo[] = [];
const push = (label: string, revert: Undo['revert']) => { undos.push({ label, revert }); if (undos.length > 50) undos.shift(); };
export const undoDepth = () => undos.length;
export const clearUndo = () => { undos.length = 0; };

const app = () => useApp.getState();
const ask = (say: string, reason: string): Outcome => ({ status: 'confirmation', requiresConfirmation: true, say, reason });
const ok = (say: string, data: Record<string, unknown>, rows?: Row[], undoable = false): Ok => ({ status: 'ok', say, data, rows, undoable });
/** Résultat à jour ; une erreur du moteur est signalée, jamais remplacée par un ancien chiffre. */
async function current(): Promise<SimulationResult> {
  if (!app().dyn?.playing) await app().settle();
  const { result, engineError } = app();
  if (engineError) throw new ToolError(`Le moteur a échoué : ${engineError}`);
  if (!result) throw new ToolError('Aucun résultat de calcul disponible.');
  return result;
}
const unconverged = (r: SimulationResult) => (r.converged ? {} : { avertissement: 'Calcul non convergé : valeurs indicatives.' });
const caveat = (r: SimulationResult) => (r.converged ? '' : ' Attention, le calcul n\'a pas convergé.');
const first = (rows: Row[]) => (rows[0] ? ` ${rows[0].label} : ${rows[0].before} → ${rows[0].after}.` : ' Aucun effet notable sur les résultats.');
const VIEW: Record<ToolInput<'set_view_mode'>['mode'], { v: ViewMode; say: string }> = { split: { v: 'scinde', say: 'Vue scindée.' }, pfd: { v: 'pfd', say: 'Schéma de procédé.' }, '3d': { v: 'usine', say: 'Usine 3D.' } };

const EXEC: { [K in ToolName]: (i: ToolInput<K>, confirmed: boolean) => Promise<Outcome> } = {
  async get_simulation_report() {
    const r = await current(), fs = app().fs, alerts = r.alerts.filter((a) => a.level !== 'info'), top = constrained(fs, r), b = balance(r);
    const kpi = fs.nodes.filter((n) => !['feed', 'mixer', 'valve'].includes(n.type)).map((n) => ({ id: n.id, nom: n.name, resultats: Object.fromEntries((r.nodes[n.id]?.metrics ?? []).slice(0, 5).map((m) => [m.label, show(m.value, m.dim)])) }));
    const rows: Row[] = [{ label: 'Écart matière', value: b.ecartMatiere }, { label: 'Écart énergie', value: b.ecartEnergie }, { label: 'Convergence', value: r.converged ? 'oui' : 'non' }, ...kpi.flatMap((k) => Object.entries(k.resultats).slice(0, 2).map(([l, v]) => ({ label: `${k.nom} · ${l}`, value: v }))).slice(0, 8), ...alerts.map((a) => ({ label: `${a.level} · ${nameOf(fs, a.nodeId)}`, value: a.message }))];
    const say = `${r.converged ? 'Calcul convergé' : 'Calcul non convergé'}, écart de bilan matière ${b.ecartMatiere}, énergie ${b.ecartEnergie}. ${alerts.length ? `${alerts.length} alerte${alerts.length > 1 ? 's' : ''} : ${alerts[0].message}` : 'Aucune alerte.'}`;
    return ok(say, { procede: fs.name, bilan: b, indicateurs: kpi, alertes: r.alerts.map((a) => alertText(fs, a)), equipementsContraints: top, ...unconverged(r) }, rows);
  },
  async inspect_unit({ unitId }) {
    const r = await current(), fs = app().fs, node = findNode(fs, unitId), q = r.nodes[node.id], m = unitModel(node.type), p = fullParams(node);
    if (!q) throw new ToolError(`« ${node.name} » n'a pas de résultat.`);
    const inputs = fs.edges.filter((e) => e.target === node.id && r.streams[e.id]).map((e) => ({ id: e.id, port: e.targetPort, ...streamInfo(fs, r, r.streams[e.id]) }));
    const data = {
      id: node.id, nom: node.name, type: m.label, parametres: targets(fs, node).map((t) => describeTarget(t, p)), entrees: inputs, sorties: Object.entries(q.outlets).map(([port, s]) => ({ port, ...streamInfo(fs, r, s) })),
      resultats: Object.fromEntries(q.metrics.map((x) => [x.label, show(x.value, x.dim)])), profils: q.profiles.map(profileInfo), alertes: q.alerts.map((a) => alertText(fs, a)), ecartMatiere: fmt(q.errM), ecartEnergie: fmt(q.errH), modelAssumptions: m.assumptions, ...unconverged(r),
    };
    const rows = [...q.metrics.map((x) => ({ label: x.label, value: show(x.value, x.dim) })), { label: 'Hypothèses du modèle', value: m.assumptions.join(' · ') }];
    return ok(`${node.name}, ${m.label.toLowerCase()}. ${q.metrics.slice(0, 2).map((x) => `${x.label} : ${show(x.value, x.dim)}`).join(', ')}. Modèle simplifié, hypothèses dans la carte.`, data, rows);
  },
  async inspect_stream({ streamId }) {
    const r = await current(), fs = app().fs, e = fs.edges.find((x) => x.id === streamId);
    if (!e || !r.streams[streamId]) throw new ToolError(`Courant inconnu : « ${streamId} ». Disponibles : ${fs.edges.map((x) => `${x.id} (${nameOf(fs, x.source)} → ${nameOf(fs, x.target)})`).join(', ')}.`);
    const s = streamInfo(fs, r, r.streams[streamId]), { composition, ...rest } = s, title = `${nameOf(fs, e.source)} → ${nameOf(fs, e.target)}`;
    return ok(`${title} : ${s.temperature}, ${s.pression}, ${s.debitMassique}.`, { id: e.id, liaison: title, ...s, ...unconverged(r) }, [['Température', rest.temperature], ['Pression', rest.pression], ['Débit molaire', rest.debitMolaire], ['Débit volumique', rest.debitVolumique], ['Fraction vapeur', rest.fractionVapeur], ...Object.entries(composition)].map(([label, value]) => ({ label, value })));
  },
  async update_unit_param(i, confirmed) {
    const { fs, presetId } = app(), { node, target: t, si } = resolve(fs, i), old = t.get(fullParams(node)), before = showValue(t, old), after = showValue(t, si), title = `${node.name}, ${t.label.toLowerCase()}`;
    if (old === si) return ok(`${title} : déjà à ${after}.`, { before, after, deltaSummary: [], newAlerts: [] });
    const why = outOfNominal(presetId, node, t, si);
    if (why && !confirmed) return ask(`${title} : passer de ${before} à ${after} ?`, why);
    // En dynamique, l'état affiché évolue encore : on compare les deux régimes permanents
    const live = !!app().dyn, base = live ? await engine.solveScenario(fs) : await current(), root = t.key.split('.')[0], had = root in node.params, prev = structuredClone(node.params[root]);
    app().edit((d) => { const n = d.nodes.find((x) => x.id === node.id); if (n) applyTo(n, t, si); });
    const written = JSON.stringify(app().fs.nodes.find((x) => x.id === node.id)?.params[root]);
    push(`${title} : retour à ${before}`, () => {
      const n = app().fs.nodes.find((x) => x.id === node.id);
      if (!n) throw new ToolError(`« ${node.name} » n'est plus dans le procédé.`);
      if (JSON.stringify(n.params[root]) !== written) throw new ToolError(`${title} a été modifié depuis à la main : je n'y touche pas.`);
      app().edit((d) => { const x = d.nodes.find((q) => q.id === node.id); if (!x) return; if (had) x.params[root] = prev; else delete x.params[root]; });
    });
    const r = await current().catch((e: unknown) => { throw new ToolError(`${title} est réglé à ${after}, mais ${e instanceof Error ? e.message : String(e)} Dites « annule » pour revenir à ${before}.`); }), next = live ? await engine.solveScenario(app().fs) : r, rows = diff(fs, base, next, [node.id]), al = alertDiff(fs, base, next);
    return ok(`${title} : ${before} → ${after}.${first(rows)}${al.newAlerts[0] ? ` Nouvelle alerte : ${al.newAlerts[0].message}` : ''}${caveat(next)}${t.active ? '' : ' Ce réglage est sans effet dans le régime actuel.'}`,
      { before, after, deltaSummary: rows, ...al, ...(live ? { base: 'comparaison des régimes permanents ; la simulation dynamique y tend' } : {}), ...(t.active ? {} : { sansEffet: true }), ...unconverged(next) }, [{ label: t.label, before, after }, ...rows, ...al.newAlerts.map((a) => ({ label: `Nouvelle alerte · ${a.niveau}`, value: a.message })), ...al.resolvedAlerts.map((a) => ({ label: 'Alerte levée', value: a.message }))], true);
  },
  async set_simulation_mode({ mode, running, speed, reset }) {
    if (mode === undefined && running === undefined && speed === undefined && !reset) throw new ToolError('Précisez le mode, la lecture, la vitesse ou la remise à zéro.');
    const was = app().dyn;
    if (mode === 'steady') {
      if (running || speed !== undefined || reset) throw new ToolError('Lecture, vitesse et remise à zéro ne concernent que le mode dynamique.');
      app().stopDyn(); await app().settle();
    } else {
      await current();
      if (reset || !app().dyn) await app().restart(reset ? was?.mode : 'permanent');
      if (speed !== undefined) app().setSpeed(SPEEDS.reduce((a, v) => (Math.abs(Math.log(v / speed)) < Math.abs(Math.log(a / speed)) ? v : a)));
      if (running === true) await app().play(); else if (running === false) app().pause();
    }
    // La remise à zéro perd l'état intégré : rien à annuler dans ce cas
    if (!reset) push('mode de simulation précédent', async () => { if (!was) { app().stopDyn(); return; } if (!app().dyn) await app().restart(was.mode); app().setSpeed(was.speed); if (was.playing) await app().play(); else app().pause(); });
    const d = app().dyn, units = d?.units.map((id) => nameOf(app().fs, id)) ?? [];
    return ok(!d ? 'Régime permanent.' : `${reset ? 'Retour à t = 0. ' : ''}Simulation dynamique ${d.playing ? 'en marche' : 'en pause'}${units.length ? '' : ', mais aucun équipement n\'a de modèle dynamique'}.`, { mode: d ? 'dynamic' : 'steady', running: d?.playing ?? false, speed: d?.speed, equipementsDynamiques: units }, d ? [{ label: 'Vitesse', value: `${d.speed} s simulées par seconde` }, { label: 'Équipements dynamiques', value: units.join(', ') || 'aucun' }] : undefined, !reset);
  },
  async run_rtd_pulse({ unitId, tracerAmount }) {
    await current();
    const fs = app().fs, node = unitId ? findNode(fs, unitId) : undefined, capable = await engine.runRtdPulse(fs);
    if (!capable.length) throw new ToolError('Aucun équipement de ce procédé n\'a de distribution des temps de séjour calculable.');
    if (node && !capable.some((r) => r.nodeId === node.id)) throw new ToolError(`« ${node.name} » n'a pas de distribution des temps de séjour. Possibles : ${capable.map((r) => nameOf(fs, r.nodeId)).join(', ')}.`);
    const sel = app().selected, id = node?.id ?? (sel?.kind === 'node' && capable.some((r) => r.nodeId === sel.id) ? sel.id : capable[0].nodeId);
    app().select({ kind: 'node', id });
    await app().injectTracer(id, tracerAmount);
    const r = capable.find((x) => x.nodeId === id)!, N = (r.tMean * r.tMean) / r.variance, live = app().dyn?.tInj != null;
    const rows = [{ label: 'Temps de séjour moyen', value: show(r.tMean, 'temps') }, { label: 'Temps de passage V/Q', value: show(r.tau, 'temps') }, { label: 'Nombre de cuves équivalent', value: fmt(N) }, { label: 'Aire sous E(t)', value: fmt(r.area, 4) }];
    return ok(`${live ? 'Traceur injecté' : 'Courbes de temps de séjour calculées'} dans ${nameOf(fs, id)}. Temps de séjour moyen ${rows[0].value}, équivalent à ${fmt(N)} cuve${N >= 2 ? 's' : ''} en série.`, { equipement: nameOf(fs, id), injectionDynamique: live, ...Object.fromEntries(rows.map((x) => [x.label, x.value])) }, rows);
  },
  async compare_scenarios({ label, patches }) {
    const fs = structuredClone(app().fs), next = patched(fs, patches), changes = patches.map((p) => { const { node, target: t, si } = resolve(fs, p); return { label: `${node.name} · ${t.label}`, before: showValue(t, t.get(fullParams(node))), after: showValue(t, si) }; });
    const [a, b] = await Promise.all([engine.solveScenario(fs), engine.solveScenario(next)]), rows = diff(fs, a, b, patches.map((p) => findNode(fs, p.unitId).id), 10), al = alertDiff(fs, a, b);
    return ok(`Variante « ${label} », calculée sur une copie.${first(rows)}${al.newAlerts[0] ? ` Elle déclenche une alerte : ${al.newAlerts[0].message}` : ''}${caveat(b)}`, { label, modifications: changes, comparaison: rows, bilanVariante: balance(b), ...al, ...unconverged(b) }, [...changes, ...rows, ...al.newAlerts.map((x) => ({ label: `Alerte de la variante · ${x.niveau}`, value: x.message }))]);
  },
  find_value_for_target: findValue,
  sweep_unit_param: sweepParam,
  async focus_camera_on_unit({ unitId }) {
    const node = unitId === null ? null : findNode(app().fs, unitId);
    useScene.getState().focusOn(node?.id ?? null);
    return ok(node ? `Caméra sur ${node.name}.` : 'Vue d\'ensemble.', { unitId: node?.id ?? null });
  },
  async set_view_mode({ mode }) {
    const was = app().view;
    app().setView(VIEW[mode].v);
    if (was !== VIEW[mode].v) push('vue précédente', () => app().setView(was));
    return ok(VIEW[mode].say, { mode }, undefined, was !== VIEW[mode].v);
  },
  async toggle_hologram_mode({ enabled }) {
    const was = useScene.getState().holo, on = useScene.getState().setHolo(enabled);
    if (was !== on) push('affichage précédent', () => { useScene.getState().setHolo(was); });
    return ok(on ? 'Mode hologramme activé.' : 'Atelier clair.', { enabled: on }, undefined, was !== on);
  },
  async switch_preset({ presetId }, confirmed) {
    const p = PRESETS.find((x) => x.id === presetId);
    if (!p) throw new ToolError(`Scénario inconnu : « ${presetId} ». Disponibles : ${PRESETS.map((x) => `${x.id} (${x.title})`).join(', ')}.`);
    if (!confirmed) return ask(`Charger le scénario « ${p.title} » ?`, 'Le procédé affiché sera remplacé, avec ses modifications.');
    const old: { fs: Flowsheet; id: string | null; project: string | null } = { fs: app().fs, id: app().presetId, project: app().projectId };
    app().load(p.flowsheet, p.id);
    push(`procédé « ${old.fs.name} »`, () => app().load(old.fs, old.id, old.project));
    const r = await current();
    return ok(`Scénario « ${p.title} » chargé.`, { presetId, titre: p.title, bilan: balance(r), alertes: r.alerts.map((a) => alertText(p.flowsheet, a)) }, undefined, true);
  },
  async undo_last_jarvis_action() {
    const u = undos.pop();
    if (!u) throw new ToolError('Aucune action du copilote à annuler.');
    await u.revert(); await current();
    return ok(`Annulé : ${u.label}.`, { annule: u.label });
  },
};
const zodText = (e: z.ZodError) => e.issues.map((i) => `${i.path.join('.') || 'entrée'} : ${i.message}`).join(' ; ');

/** Point d'entrée unique : valide l'entrée, exécute, ne lève jamais. */
export async function runTool(name: string, input: unknown, confirmed = false): Promise<Outcome> {
  if (!Object.hasOwn(SCHEMAS, name)) return { status: 'erreur', say: `Outil inconnu : ${name}.` };
  const p = SCHEMAS[name as ToolName].safeParse(input);
  if (!p.success) return { status: 'erreur', say: `Entrée refusée, ${zodText(p.error)}` };
  try { return await (EXEC[name as ToolName] as (i: unknown, c: boolean) => Promise<Outcome>)(p.data, confirmed); }
  catch (e) { return { status: 'erreur', say: e instanceof Error ? e.message : String(e) }; }
}
