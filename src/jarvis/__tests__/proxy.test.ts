import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import Anthropic from '@anthropic-ai/sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { jarvisHandler } from '../../../server/jarvisProxy.ts';
import { TOOL_NAMES } from '../toolSchemas';

const KEY = 'cle-de-test-secrete', open: Server[] = [];
afterEach(() => { for (const s of open.splice(0)) { s.closeAllConnections(); s.close(); } });
const listen = (s: Server) => new Promise<number>((r) => { open.push(s); s.listen(0, '127.0.0.1', () => r((s.address() as AddressInfo).port)); });
type Sent = { body: Record<string, unknown> & { tools: { name: string; strict: boolean; input_schema: Record<string, unknown> }[] }; headers: Record<string, unknown> };
/** Fausse API : le vrai SDK lui parle, on lit ce qu'il envoie */
async function setup(env: Record<string, string> = {}, answers: [number, object][] = [[200, { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: 'Bonjour' }], stop_reason: 'end_turn', usage: {} }]]) {
  const sent: Sent[] = [];
  const api = await listen(createServer((q, s) => { let b = ''; q.on('data', (c) => { b += c; }).on('end', () => { sent.push({ body: JSON.parse(b), headers: q.headers }); const [code, body] = answers[Math.min(sent.length - 1, answers.length - 1)]; s.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body)); }); }));
  const h = jarvisHandler({ ANTHROPIC_API_KEY: KEY, ANTHROPIC_MODEL: 'modele-de-test', ...env }, (apiKey) => new Anthropic({ apiKey, baseURL: `http://127.0.0.1:${api}`, maxRetries: 0 }));
  const port = await listen(createServer((q, s) => { void h(q, s).then((d) => { if (!d) s.writeHead(404).end('{}'); }); }));
  const call = (path: string, o: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) => new Promise<{ status: number; json: Record<string, unknown>; raw: string }>((ok, ko) => {
    const q = request({ host: '127.0.0.1', port, path, method: o.method ?? 'POST', headers: { host: `localhost:${port}`, 'content-type': 'application/json', ...o.headers } }, (r) => { let t = ''; r.on('data', (c) => { t += c; }).on('end', () => ok({ status: r.statusCode ?? 0, json: JSON.parse(t), raw: t })); });
    q.on('error', ko); q.end(o.body === undefined ? undefined : typeof o.body === 'string' ? o.body : JSON.stringify(o.body));
  });
  return { sent, call, port };
}
const hello = { messages: [{ role: 'user', content: [{ type: 'text', text: 'Bonjour' }] }] };

describe('proxy local', () => {
  it('sans clé ou sans modèle : inactif, et la demande est refusée proprement', async () => {
    for (const env of [{ ANTHROPIC_API_KEY: '' }, { ANTHROPIC_MODEL: '' }] as Record<string, string>[]) { const { call, sent } = await setup(env); expect((await call('/api/jarvis/status', { method: 'GET' })).json.active).toBe(false); expect((await call('/api/jarvis', { body: hello })).status).toBe(503); expect(sent.length).toBe(0); }
  });
  it('envoie le modèle de l\'environnement et les outils stricts ; la clé ne revient jamais au navigateur', async () => {
    const { call, sent } = await setup(), st = await call('/api/jarvis/status', { method: 'GET' }), r = await call('/api/jarvis', { body: hello });
    expect(st.json).toEqual({ active: true }); expect(r.json).toEqual({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Bonjour' }] }); expect(st.raw + r.raw).not.toContain(KEY);
    const { body, headers } = sent[0];
    expect([headers['x-api-key'], headers.authorization].join()).toContain(KEY); expect(body.model).toBe('modele-de-test'); expect(body.tools.map((t) => t.name)).toEqual(TOOL_NAMES);
    for (const k of ['temperature', 'top_p', 'thinking', 'tool_choice']) expect(body).not.toHaveProperty(k);
    // Mode strict : objets fermés, aucun mot-clé non pris en charge
    const walk = (v: unknown): void => { if (!v || typeof v !== 'object') return; const o = v as Record<string, unknown>; if (o.type === 'object') expect(o.additionalProperties).toBe(false); for (const k of ['minimum', 'exclusiveMinimum', 'minLength', '$schema', 'nullable']) expect(o).not.toHaveProperty(k); Object.values(o).forEach(walk); };
    for (const t of body.tools) { expect(t.strict).toBe(true); expect(t.input_schema.type).toBe('object'); walk(t.input_schema); }
  });
  it('refuse un autre site, un hôte détourné, un autre type de contenu et une charge invalide', async () => {
    const { call, sent, port } = await setup(), bad = async (o: Parameters<typeof call>[1]) => (await call('/api/jarvis', { body: hello, ...o })).status;
    expect(await bad({ headers: { origin: 'https://exemple.fr' } })).toBe(403); expect(await bad({ headers: { host: 'pirate.exemple' } })).toBe(403); expect(await bad({ headers: { origin: 'null' } })).toBe(403);
    expect(await bad({ headers: { 'content-type': 'text/plain' } })).toBe(415); expect(await bad({ body: '{oups' })).toBe(400); expect(await bad({ body: { messages: [] } })).toBe(400); expect(await bad({ body: { ...hello, model: 'autre' } })).toBe(400); expect(await bad({ body: { messages: [{ role: 'system', content: 'x' }] } })).toBe(400); expect(await bad({ method: 'PUT' })).toBe(405);
    expect(sent.length).toBe(0); expect(await bad({ headers: { origin: `http://localhost:${port}` } })).toBe(200);
  });
  it('limite le débit', async () => { const { call } = await setup({ JARVIS_RATE_PER_MIN: '2' }), st: number[] = []; for (let i = 0; i < 3; i++) st.push((await call('/api/jarvis', { body: hello })).status); expect(st).toEqual([200, 200, 429]); });
  it('se passe de la reprise sur refus si le modèle ne l\'accepte pas', async () => {
    const good = { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: {} }, { call, sent } = await setup({}, [[400, { type: 'error', error: { type: 'invalid_request_error', message: 'fallbacks is not supported on this model' } }], [200, good]]);
    expect((await call('/api/jarvis', { body: hello })).status).toBe(200); await call('/api/jarvis', { body: hello });
    expect(sent.map((s) => 'fallbacks' in s.body)).toEqual([true, false, false]);
  });
  it('traduit les erreurs de l\'API sans divulguer la réponse brute', async () => {
    const err = (m: string) => ({ type: 'error', error: { type: 'x', message: m } });
    for (const [code, re] of [[401, /Clé API refusée/], [404, /Modèle introuvable/], [429, /Limite de débit/], [500, /code 500/]] as [number, RegExp][]) { const { call } = await setup({}, [[code, err(`détail interne ${KEY}`)]]), r = await call('/api/jarvis', { body: hello }); expect(r.json.error).toMatch(re); expect(r.raw).not.toContain(KEY); }
  });
});
