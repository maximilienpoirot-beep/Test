import { describe, expect, it } from 'vitest';
import { LlmError, LlmSession, llmStatus, MAX_STEPS } from '../llmClient';
import { unverified } from '../numbers';
import type { Outcome } from '../tools';

const reply = (stop_reason: string, ...content: object[]) => ({ stop_reason, content });
const text = (t: string) => ({ type: 'text', text: t }), use = (name: string, input: object = {}, id = 'tu1') => ({ type: 'tool_use', id, name, input });
/** Proxy scénarisé : enregistre les conversations reçues */
function proxy(script: (object | Response)[]) {
  const seen: { role: string; content: { type: string; content?: string; is_error?: boolean; text?: string }[] }[][] = [];
  const post = (async (_: string, init?: RequestInit) => { seen.push(JSON.parse(String(init?.body)).messages); const r = script[Math.min(seen.length - 1, script.length - 1)]; return r instanceof Response ? r : new Response(JSON.stringify(r)); }) as typeof fetch;
  return { seen, post };
}
const ok = (data: Record<string, unknown>): Outcome => ({ status: 'ok', say: 'fait', data });

describe('contrôle des chiffres annoncés', () => {
  const src = ['{"T":"312,9\u202f°C","Q":"1\u202f234,5\u202fkW","err":"2,03·10⁻¹¹","X":"76,7\u202f%","nom":"R-101"}'];
  it('accepte valeurs reprises, arrondis, repères et petits entiers', () => { for (const t of ['R-101 sort à 312,9 °C', 'environ 313 °C', '1234,5 kW', '1 235 kW', 'un écart de 2,03·10⁻¹¹', 'une conversion de 77 %', 'les 3 effets et le C-601', 'du CO2 à 76.7 %']) expect(unverified(t, src), t).toEqual([]); });
  it('signale les valeurs inventées ou calculées de tête', () => { expect(unverified('La marge est de 42 K, soit 5 % de moins', src)).toEqual(['42', '5']); expect(unverified('312,8 °C', src)).toEqual(['312,8']); expect(unverified('2,03·10⁻⁹', src).length).toBe(1); });
});

describe('boucle d\'outils', () => {
  it('exécute les outils, renvoie tous les résultats ensemble et garde les blocs de l\'assistant intacts', async () => {
    const thinking = { type: 'thinking', thinking: '', signature: 'abc' }, p = proxy([reply('tool_use', thinking, use('get_simulation_report', {}, 'a'), use('inspect_unit', { unitId: 'Z' }, 'b')), reply('end_turn', text('La conversion est de 76,7 %.')), reply('end_turn', text('Oui.'))]);
    const s = new LlmSession(p.post), calls: string[] = [];
    const r = await s.send('Quelle conversion ?', '{}', async (n) => { calls.push(n); return n === 'inspect_unit' ? { status: 'erreur', say: 'inconnu' } : ok({ X: '76,7 %' }); });
    expect(r).toEqual({ text: 'La conversion est de 76,7 %.' }); expect(calls).toEqual(['get_simulation_report', 'inspect_unit']);
    expect(p.seen[1][1]).toEqual({ role: 'assistant', content: [thinking, use('get_simulation_report', {}, 'a'), use('inspect_unit', { unitId: 'Z' }, 'b')] });
    expect(p.seen[1][2].content).toMatchObject([{ type: 'tool_result', tool_use_id: 'a' }, { type: 'tool_result', tool_use_id: 'b', is_error: true }]);
    s.note('update_unit_param : purge 5 → 10');
    await s.send('Merci', '{}', async () => ok({}));
    // L'historique ne fait que s'allonger
    expect(p.seen[2].slice(0, 3)).toEqual(p.seen[1]); expect(p.seen[2].at(-1)!.content[0].text).toMatch(/purge 5 → 10/);
  });
  it('s\'arrête après cinq étapes, sans polluer l\'historique', async () => {
    const p = proxy([reply('tool_use', use('get_simulation_report'))]), s = new LlmSession(p.post);
    await expect(s.send('Boucle', '{}', async () => ok({}))).rejects.toThrow(/5 étapes/);
    expect(p.seen.length).toBe(MAX_STEPS); expect(s.length).toBe(0);
  });
  it('n\'exécute aucun outil d\'une réponse coupée, refusée ou hors schéma', async () => {
    for (const stop of ['max_tokens', 'refusal', 'schema_enforcement_failed']) { let n = 0; await expect(new LlmSession(proxy([reply(stop, use('switch_preset', { presetId: 'hx' }))]).post).send('x', '{}', async () => { n++; return ok({}); })).rejects.toThrow(LlmError); expect(n).toBe(0); }
  });
  it('une action à confirmer revient au modèle comme non exécutée', async () => {
    const p = proxy([reply('tool_use', use('switch_preset', { presetId: 'hx' })), reply('end_turn', text('Confirmez le chargement.'))]);
    await new LlmSession(p.post).send('Charge', '{}', async () => ({ status: 'confirmation', requiresConfirmation: true, say: 'Charger ?', reason: 'remplace tout' }));
    expect(JSON.parse(p.seen[1][2].content[0].content!)).toMatchObject({ requiresConfirmation: true, etat: expect.stringMatching(/non exécuté/) });
  });
  it('fait corriger un chiffre sans source, puis avertit s\'il persiste', async () => {
    const p = proxy([reply('end_turn', text('Il fait 85 °C.')), reply('end_turn', text('La température est dans la carte.'))]);
    expect(await new LlmSession(p.post).send('T ?', '{}', async () => ok({}))).toEqual({ text: 'La température est dans la carte.' }); expect(p.seen.length).toBe(2);
    expect((await new LlmSession(proxy([reply('end_turn', text('Il fait 85 °C.'))]).post).send('T ?', '{}', async () => ok({}))).warning).toMatch(/85/);
  });
  it('erreurs du proxy lisibles ; statut faux sans serveur', async () => {
    await expect(new LlmSession(proxy([new Response('{"error":"Clé API refusée."}', { status: 502 })]).post).send('x', '{}', async () => ok({}))).rejects.toThrow('Clé API refusée.');
    expect(await llmStatus((async () => { throw new TypeError('hors ligne'); }) as typeof fetch)).toBe(false);
    expect(await llmStatus((async () => new Response('<html>')) as typeof fetch)).toBe(false);
    expect(await llmStatus((async () => new Response('{"active":true}')) as typeof fetch)).toBe(true);
  });
});
