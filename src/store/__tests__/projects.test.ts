import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compounds } from '../../engine/compounds';
import { PRESETS } from '../../engine/presets';

// Le calcul n'intervient pas ici : seul l'enregistrement est observé
vi.mock('../engine', () => ({ engine: { solveSteady: () => new Promise(() => undefined), dynStop: async () => undefined } }));

type Doc = Record<string, unknown>;
class Disk { m = new Map<string, string>(); full = false; getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { if (this.full) throw new Error('quota'); this.m.set(k, v); } removeItem(k: string) { this.m.delete(k); } }
/** Compte partagé par plusieurs appareils */
class Account {
  docs = new Map<string, Doc>(); down = false; writes = 0; paths = new Set<string>();
  host() {
    const check = () => { if (this.down) throw Object.assign(new Error('x'), { code: 'unavailable' }); };
    const collection = (path: string) => { this.paths.add(path); return {
      get: async () => { check(); return { docs: [...this.docs].map(([id, d]) => ({ id, exists: true, data: () => d, metadata: { fromCache: false } })), metadata: { fromCache: false } }; },
      doc: (id: string) => ({ set: async (d: Doc) => { check(); this.writes++; this.docs.set(id, d); }, delete: async () => { check(); this.docs.delete(id); } }),
    }; };
    return { use: async (n: string) => (n === 'db' ? { collection } : n === 'user' ? { id: async () => 'u_1' } : null) };
  }
}
/** Ouvre la page : modules neufs, stockage conservé */
async function visit(disk: Disk, account?: Account) {
  vi.resetModules(); vi.stubGlobal('localStorage', disk); vi.stubGlobal('claude', account?.host());
  const { useApp } = await import('../index'), { useProjects } = await import('../projects');
  return { app: () => useApp.getState(), pro: () => useProjects.getState() };
}
const flush = async () => { await vi.advanceTimersByTimeAsync(2000); };
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: 1_000_000 }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('projets enregistrés', () => {
  it('un nouveau procédé s\'enregistre à la première modification et se retrouve après rechargement', async () => {
    const disk = new Disk(), a = await visit(disk);
    a.pro().create(); expect(a.pro().list).toHaveLength(0); expect(a.app().presetId).toBeNull();
    a.app().setChemistry(compounds('eau', 'ethanol'), []); a.app().addNode('feed', 0, 0); expect(a.pro().list.map((e) => [e.name, e.units])).toEqual([['Nouveau procédé', 1]]);
    const id = a.app().projectId!, b = await visit(disk);
    expect(b.app().projectId).toBe(id); expect(b.app().fs.nodes).toHaveLength(1);
    b.app().load(PRESETS[2].flowsheet, PRESETS[2].id); expect(b.app().projectId).toBeNull(); b.app().addNode('valve', 0, 0); expect(b.pro().read(id)!.nodes).toHaveLength(1);
    b.pro().create(); b.app().addNode('valve', 0, 0); expect(b.pro().list.map((e) => e.name).sort()).toEqual(['Nouveau procédé', 'Nouveau procédé 2']);
    b.pro().open(id); expect(b.app().fs.nodes.map((n) => n.type)).toEqual(['feed']);
  });
  it('annuler revient au bon projet sans jamais écrire un procédé dans un autre', async () => {
    const { app, pro } = await visit(new Disk());
    pro().create(); app().addNode('feed', 0, 0); const one = app().projectId!;
    pro().create(); app().addNode('valve', 0, 0); app().addNode('valve', 0, 0); const two = app().projectId!;
    app().undo(); app().undo(); expect([app().projectId, app().fs.nodes.length]).toEqual([two, 0]);
    app().undo(); expect([app().projectId, app().fs.nodes[0].type]).toEqual([one, 'feed']);
    app().addNode('mixer', 0, 0);
    expect(pro().read(one)!.nodes.map((n) => n.type)).toEqual(['feed', 'mixer']); expect(pro().read(two)!.nodes).toEqual([]);
  });
  it('enregistrer un scénario en fait une copie ; le scénario et l\'annulation restent intacts', async () => {
    const { app, pro } = await visit(new Disk()), p = PRESETS[2];
    app().load(p.flowsheet, p.id); app().setParam('R1', 'V', 2); pro().keepCurrent();
    expect(app().presetId).toBeNull(); expect(app().fs.name).toBe(`${p.title} (copie)`); const id = app().projectId;
    app().undo(); expect(app().projectId).toBe(id); expect(app().fs.name).toBe(`${p.title} (copie)`); expect(app().fs.nodes.find((n) => n.id === 'R1')!.params.V).toBe(1.136);
  });
  it('supprimer détache le procédé affiché et ne le ressuscite pas', async () => {
    const { app, pro } = await visit(new Disk()); pro().create(); app().addNode('feed', 0, 0); const id = app().projectId!;
    pro().remove(id); expect(app().projectId).toBeNull(); app().addNode('valve', 0, 0); app().undo(); app().undo(); app().addNode('valve', 0, 0); expect(pro().list).toEqual([]); expect(pro().read(id)).toBeNull();
  });
  it('stockage plein : le projet reste utilisable et l\'utilisateur est prévenu', async () => {
    const disk = new Disk(), { app, pro } = await visit(disk); disk.full = true; pro().create(); app().addNode('feed', 0, 0);
    expect(pro().full).toBe(true); expect(pro().read(app().projectId!)!.nodes).toHaveLength(1);
  });
});

describe('compte Claude', () => {
  it('un projet créé sur un appareil s\'ouvre et se modifie sur l\'autre, sans aller-retour inutile', async () => {
    const acc = new Account(), d1 = new Disk(), d2 = new Disk(), a = await visit(d1, acc);
    a.pro().create(); a.app().addNode('feed', 0, 0); await flush(); expect(a.pro().place).toBe('compte'); expect(acc.paths).toEqual(new Set(['data/users/u_1'])); const id = a.app().projectId!;
    vi.setSystemTime(2_000_000); const b = await visit(d2, acc); await b.pro().sync(); expect(b.pro().list.map((e) => e.id)).toEqual([id]);
    b.pro().open(id); b.app().addNode('valve', 300, 0); await flush();
    // Retour sur le premier appareil, projet encore ouvert : la version récente s'affiche
    vi.setSystemTime(3_000_000); const c = await visit(d1, acc); expect(c.app().fs.nodes).toHaveLength(1); const w = acc.writes; await c.pro().sync(); await flush();
    expect(c.app().fs.nodes).toHaveLength(2); expect(c.app().projectId).toBe(id); expect(acc.writes).toBe(w);
    c.pro().remove(id); await flush(); expect(acc.docs.size).toBe(0);
    const e = await visit(d2, acc); await e.pro().sync(); expect(e.pro().list).toEqual([]);
  });
  it('compte injoignable : rien n\'est perdu, l\'envoi reprend plus tard', async () => {
    const acc = new Account(), disk = new Disk(), a = await visit(disk, acc); acc.down = true;
    a.pro().create(); a.app().addNode('feed', 0, 0); await flush(); expect(a.pro().place).toBe('echec'); await a.pro().sync(); expect(a.pro().list).toHaveLength(1);
    acc.down = false; const b = await visit(disk, acc); await b.pro().sync(); expect(acc.docs.size).toBe(1); expect(b.pro().list).toHaveLength(1); expect(b.pro().place).toBe('compte');
  });
  it('un document abîmé sur le compte est ignoré', async () => {
    const acc = new Account(); acc.docs.set('p-x', { name: 'x', updated: 5, json: '{"version":1}' }); acc.docs.set('p-y', { name: 'y', updated: 5, json: 'non' });
    const { pro } = await visit(new Disk(), acc); await pro().sync(); expect(pro().list).toEqual([]); expect(acc.docs.size).toBe(2);
  });
});
