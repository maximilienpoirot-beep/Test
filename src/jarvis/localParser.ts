/**
 * Parseur déterministe des commandes françaises, sans réseau. Il ne répond que s'il est sûr :
 * une phrase ambiguë ou inconnue est rejetée avec sa raison, et part vers le modèle de langage s'il est disponible.
 */
import { PRESETS } from '../engine/presets';
import type { Flowsheet } from '../engine/schema';
import { allUnitKeys, parseDelta, parseSi, unitKey } from '../ui/units';
import { currentValue, matchParam, matchUnit, normalize, score, type ParamHit } from './match';
import type { ToolInput, ToolName } from './toolSchemas';

export type Call = { [K in ToolName]: { name: K; input: ToolInput<K> } }[ToolName];
export type Parsed = { kind: 'calls'; calls: Call[] } | { kind: 'reply'; answer: 'oui' | 'non' } | { kind: 'unknown'; reason?: string };
export interface ParseContext { fs: Flowsheet; selected?: string | null }

const call = <K extends ToolName>(name: K, input: ToolInput<K>): Parsed => ({ kind: 'calls', calls: [{ name, input } as Call] });
const unknown = (reason?: string): Parsed => ({ kind: 'unknown', reason });
const list = (n: string[]) => [...new Set(n)].slice(0, 5).join(', ');

const UP = 'monte|montes|monter|augmente|augmenter|hausse|eleve|releve|accrois', DOWN = 'baisse|baisser|diminue|diminuer|reduis|reduit|reduire|abaisse|descends';
const SET = 'passe|passer|mets|met|mettre|regle|regler|regles|fixe|fixer|change|changer|porte|modifie|amene|ramene';
const UNITS = allUnitKeys().map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|');
const VALUE = `(-?\\d+(?:\\.\\d+)?)\\s*(${UNITS}|degres? celsius|metres? cubes?|metres? carres?)?`;
const RE = {
  polite: /^(?:(?:ok |dis )?(?:gibbs?|gibs|guibs|gips|jarvis) )?(?:s il te plait |peux tu |pourrais tu |tu peux |est ce que tu peux |je veux |je voudrais )?/,
  abs: new RegExp(`^(?:${SET}|${UP}|${DOWN}) (.+?) (?:jusqu )?(?:a|au|=) ${VALUE}$`),
  rel: new RegExp(`^(${UP}|${DOWN}) (.+?) de ${VALUE}$`),
  option: new RegExp(`^(?:${SET}|bascule) (?:(.+?) )?en (co|contre)[ -]?courant$`),
};

/** « la pression du ballon B-401 » → paramètre + équipement, quand la fin désigne sans doute possible un équipement */
function locate(text: string, c: ParseContext): ParamHit | string {
  const cut = [...text.matchAll(/ (?:de la|de l|du|des|de|d|sur le|sur la|sur|dans le|dans la|dans) /g)].reverse();
  let several: string | null = null;
  for (const m of cut) {
    const unit = matchUnit(c.fs, text.slice(m.index + m[0].length)), left = text.slice(0, m.index);
    const nodes = 'one' in unit ? [unit.one] : 'many' in unit ? unit.many : [], hits = nodes.map((n) => matchParam(c.fs, left, n)).flatMap((h) => ('one' in h ? [h.one] : []));
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) { const mine = hits.find((h) => h.node.id === c.selected); if (mine) return mine; several ??= `Plusieurs équipements possibles : ${list(hits.map((h) => h.node.name))}. Précisez lequel.`; }
  }
  const p = matchParam(c.fs, text, undefined, c.selected);
  if ('one' in p) return p.one;
  if ('many' in p) return `Plusieurs réglages possibles : ${list(p.many.map((h) => `${h.target.label} de ${h.node.name}`))}. Précisez l'équipement.`;
  return several ?? `Je ne trouve pas de réglage « ${text} » dans ce procédé.`;
}
function setParam(text: string, c: ParseContext): Parsed | null {
  const o = RE.option.exec(text);
  if (o) { const list0 = c.fs.nodes.filter((n) => n.type === 'hx_double_pipe'), u = o[1] ? matchUnit(c.fs, o[1]) : null, n = u && 'one' in u ? u.one : list0.length === 1 ? list0[0] : null; return n?.type === 'hx_double_pipe' ? call('update_unit_param', { unitId: n.id, paramKey: 'config', value: o[2] }) : unknown('Quel échangeur double tube faut-il modifier ?'); }
  const abs = RE.abs.exec(text), rel = abs ? null : RE.rel.exec(text), phrase = abs?.[1] ?? rel?.[2];
  if (!phrase) return null;
  const hit = locate(phrase, c);
  if (typeof hit === 'string') return unknown(hit);
  const { node, target: t } = hit, num = Number(abs?.[2] ?? rel?.[3]), unit = unitKey(abs?.[3] ?? rel?.[4] ?? '') || undefined;
  if (t.options) return unknown(`« ${t.label} » se règle par un choix : ${t.options.map((x) => x.label).join(', ')}.`);
  if (abs) return parseSi(num, unit, t.dim) === null ? unknown(`L'unité « ${unit} » ne convient pas à « ${t.label} ».`) : call('update_unit_param', { unitId: node.id, paramKey: t.key, value: num, ...(unit ? { unit } : {}) });
  const now = currentValue(hit), sign = new RegExp(`^(?:${UP})$`).test(rel?.[1] ?? '') ? 1 : -1;
  if (typeof now !== 'number') return unknown();
  let si: number;
  if (unit === '%') {
    if (t.dim === 'temperature') return unknown('Un pourcentage de température est ambigu : précisez un écart en degrés.');
    if (now === 0) return unknown(`« ${t.label} » vaut zéro : donnez la valeur voulue.`);
    si = now * (1 + (sign * num) / 100);
  } else {
    const d = unit || t.dim === 'none' ? parseDelta(num, unit, t.dim) : null;
    if (d === null) return unknown(`Précisez l'unité du changement de « ${t.label} ».`);
    si = now + sign * d;
  }
  return call('update_unit_param', { unitId: node.id, paramKey: t.key, value: si, unit: 'SI' });
}
function compare(text: string, c: ParseContext): Parsed {
  if (/\bco[ -]?courant/.test(text)) {
    const hx = c.fs.nodes.filter((n) => n.type === 'hx_double_pipe');
    if (hx.length !== 1) return unknown('Précisez l\'échangeur double tube à comparer.');
    const h = matchParam(c.fs, 'circulation', hx[0]), other = 'one' in h && currentValue(h.one) === 'co' ? 'contre' : 'co';
    return call('compare_scenarios', { label: other === 'co' ? 'co-courant' : 'contre-courant', patches: [{ unitId: hx[0].id, paramKey: 'config', value: other }] });
  }
  const m = new RegExp(`^compare[rz]? (.+?) (?:a|de|avec|entre) ${VALUE} (?:et|contre|ou) (?:a )?${VALUE}$`).exec(text) ?? new RegExp(`^compare[rz]? (.+?) (?:a|avec) ${VALUE}$`).exec(text);
  if (!m) return unknown('Précisez le réglage et la valeur à comparer.');
  const h = locate(m[1], c);
  if (typeof h === 'string') return unknown(h);
  const vals = [[m[2], m[3] ?? m[5]], [m[4], m[5]]].filter((v) => v[0] !== undefined);
  return { kind: 'calls', calls: vals.map(([v, u]) => { const unit = unitKey(u ?? '') || undefined; return { name: 'compare_scenarios', input: { label: `${h.target.label} à ${v.replace('.', ',')}${unit ? ` ${unit}` : ''}`, patches: [{ unitId: h.node.id, paramKey: h.target.key, value: Number(v), ...(unit ? { unit } : {}) }] } }; }) };
}
/** « quel volume pour 90 % de conversion », « combien de plateaux pour une pureté du distillat de 95 % » */
const GOAL = new RegExp(`^(?:(?:cherche|trouve|calcule|determine)(?:[ -]moi)?(?: quel(?:le)?s?)?|quel(?:le)?s?|combien)(?: (?:est|serait))?(?: (?:le|la|l|les|de|d))? (.+?) (?:me |nous )?(?:(?:faut|faudrait)(?:[ -]il)? )?(?:pour|donne|donnerait)(?: (?:avoir|atteindre|obtenir|arriver a|que))?(?: (?:un|une|la|le|l))? (?:${VALUE} (?:de |d )(.+)|(.+?) (?:de|a|=|soit|atteigne) ${VALUE})$`);
const SWEEP = new RegExp(`^(?:fais|fait|faire) varier (.+?)(?: (?:de|entre) ${VALUE} (?:a|et) ${VALUE})?$`);
const PLOT = new RegExp(`^(?:trace|dessine|montre|affiche)(?:[ -]moi)?(?: (?:le|la|l|les))? (.+?) en fonction (?:de la|de l|du|des|de|d) (.+?)(?: (?:de|entre) ${VALUE} (?:a|et) ${VALUE})?$`);
function study(text: string, c: ParseContext): Parsed | null {
  const g = GOAL.exec(text);
  if (g) {
    const h = locate(g[1], c), unit = unitKey(g[3] ?? g[7] ?? '') || undefined;
    return typeof h === 'string' ? unknown(h) : call('find_value_for_target', { unitId: h.node.id, paramKey: h.target.key, output: g[4] ?? g[5], target: Number(g[2] ?? g[6]), ...(unit ? { unit } : {}) });
  }
  const p = PLOT.exec(text), s = p ? null : SWEEP.exec(text), m = p ? p.slice(2) : s?.slice(1);
  if (!m) return null;
  const h = locate(m[0], c), rangeUnit = unitKey(m[4] ?? m[2] ?? '') || undefined;
  return typeof h === 'string' ? unknown(h) : call('sweep_unit_param', { unitId: h.node.id, paramKey: h.target.key, ...(p ? { outputs: [p[1]] } : {}), ...(m[1] !== undefined ? { min: Number(m[1]), max: Number(m[3]) } : {}), ...(rangeUnit ? { rangeUnit } : {}), showCurve: true });
}
function unitCall(text: string, c: ParseContext, make: (id: string) => Parsed): Parsed {
  const u = matchUnit(c.fs, text);
  return 'one' in u ? make(u.one.id) : unknown('many' in u ? `Plusieurs équipements possibles : ${list(u.many.map((n) => n.name))}. Précisez lequel.` : `Je ne trouve pas l'équipement « ${text} ».`);
}

export function parseCommand(input: string, c: ParseContext): Parsed {
  const t = normalize(input).replace(RE.polite, '').replace(/ s il te plait$| merci$/, '').trim();
  if (!t) return unknown();
  if (/^(oui|confirme[rz]?|je confirme|valide[rz]?|d accord|vas y)$/.test(t)) return { kind: 'reply', answer: 'oui' };
  if (/^(non|refuse|laisse tomber|n y touche pas)$/.test(t)) return { kind: 'reply', answer: 'non' };
  if (/^(annule[rz]?|defais|defaire|reviens en arriere|retour en arriere)( (la |ta |cette )?(derniere )?(action|modification|commande)| ca| cela)?$/.test(t)) return call('undo_last_jarvis_action', {});
  // Deux ordres dans la même phrase : le modèle de langage saura les enchaîner, pas ces règles
  if (/ (puis|ensuite|et (?:monte|baisse|augmente|diminue|passe|mets|lance|zoom)) /.test(` ${t} `)) return unknown('Une commande à la fois, s\'il vous plaît.');

  const q = study(t, c);
  if (q) return q;
  if (/hologramm?e|holographique/.test(t) && !/\d/.test(t)) return call('toggle_hologram_mode', { enabled: !/^(quitte|desactive|coupe|arrete|enleve|sors)/.test(t) });
  if (/^(mode |passe en |passe au |reviens a l |retour a l |retour au |affiche l )?(mode )?atelier( clair)?$/.test(t)) return call('toggle_hologram_mode', { enabled: false });
  if (/^(affiche |montre |passe en |mets )?(la |une )?vue d ensemble$/.test(t)) return call('focus_camera_on_unit', { unitId: null });
  const v = /^(?:affiche |montre |passe en |passe a |mets |retour a )?(?:la |le |l )?(?:vue )?(?:en )?(3d|3 d|usine 3d|usine|pfd|schema(?: de procede)?|2d|2 d|scindee?|partagee?)$/.exec(t);
  if (v) return call('set_view_mode', { mode: /^(3|usine)/.test(v[1]) ? '3d' : /^(scind|partag)/.test(v[1]) ? 'split' : 'pfd' });
  const z = /^(?:zoom\w*|centre\w*|cadre\w*|focus|focalise\w*|approche\w*|montre|va)(?:[ -]toi)?(?:[ -]moi)? (?:sur |vers |a )?(.+)$/.exec(t);
  if (z) return unitCall(z[1], c, (unitId) => call('focus_camera_on_unit', { unitId }));

  if (/^(injecte|lance|envoie|fais)\b.*\b(traceurs?|impulsion|dts|rtd)\b/.test(t)) { const m = /(?:dans|sur) (.+)$/.exec(t); return m ? unitCall(m[1], c, (unitId) => call('run_rtd_pulse', { unitId })) : call('run_rtd_pulse', {}); }
  if (/^((re)?lance|(re)?demarre|play|lecture|reprends|continue)( (la |une )?(simulation|lecture|dynamique|simulation dynamique))?$/.test(t)) return call('set_simulation_mode', { mode: 'dynamic', running: true });
  if (/^(pause|mets (la simulation )?en pause|arrete|stoppe?|suspends)( (la )?(simulation|lecture))?$/.test(t)) return call('set_simulation_mode', { running: false });
  if (/^(reset|reinitialise|remets a 0|recommence|redemarre a 0|retour a t ?= ?0)( (la )?simulation)?$/.test(t) || /^remets (la )?simulation a 0$/.test(t)) return call('set_simulation_mode', { reset: true });
  if (/^(passe en |reviens (en|au) |retour au |mode |quitte la dynamique)?( ?(regime )?(permanent|stationnaire))?$/.test(t) && /permanent|stationnaire|quitte/.test(t)) return call('set_simulation_mode', { mode: 'steady' });

  if (/\b(bilans?|rapport|diagnostic|alertes?|indicateurs|kpi|resume)\b/.test(t) && !/\d/.test(t) && t.split(' ').length <= 8 && !/\b(pourquoi|comment|explique|si)\b/.test(t)) return call('get_simulation_report', {});
  const i = /^(?:inspecte|analyse|detaille|details? (?:de|du|sur)|etat (?:de|du)|parametres (?:de|du)|hypotheses (?:de|du)|quel est l etat (?:de|du)) (.+)$/.exec(t);
  if (i) return unitCall(i[1], c, (unitId) => call('inspect_unit', { unitId }));
  const s = /^(?:charge|ouvre|affiche|lance|passe (?:au|a))(?: le| la| l)? (?:scenario|exemple|preset|cas)(?: de| du| numero| n)? (.+)$/.exec(t);
  if (s) { const n = Number(s[1]), p = Number.isInteger(n) ? PRESETS[n - 1] : PRESETS.map((q) => ({ q, s: Math.max(score(s[1], q.title), score(s[1], q.id)) })).sort((a, b) => b.s - a.s).find((x) => x.s >= 0.5)?.q; return p ? call('switch_preset', { presetId: p.id }) : unknown(`Scénarios disponibles : ${PRESETS.map((q, k) => `${k + 1}. ${q.title}`).join(' ; ')}.`); }
  if (/^compare/.test(t)) return compare(t, c);
  return setParam(t, c) ?? unknown();
}

/** Exemples adaptés au procédé affiché, proposés quand une phrase n'est pas comprise */
export function suggestions(fs: Flowsheet): string[] {
  const unit = fs.nodes.find((n) => !['feed', 'product', 'mixer'].includes(n.type)), has = (k: string) => fs.nodes.some((n) => n.type === k);
  return [...(has('splitter') ? ['Passe la purge à 10 %'] : []), ...(has('distillation_trays') ? ['Augmente le reflux de 10 %'] : []), ...(has('hx_double_pipe') ? ['Compare avec le co-courant'] : []), 'Quel est le bilan ?', ...(has('cstr') || has('pfr') ? ['Quel volume pour 90 % de conversion ?'] : []), ...(unit ? [`Zoom sur ${unit.name}`] : []), 'Lance la simulation', 'Injecte un traceur', 'Mode hologramme', 'Annule'].slice(0, 7);
}
