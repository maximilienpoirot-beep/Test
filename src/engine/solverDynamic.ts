/**
 * Solveur dynamique séquentiel-modulaire. Les équipements à modèle dynamique sont intégrés (RK4 à pas adaptatif, ou ROS2 semi-implicite
 * s'ils sont raides), les autres sont quasi stationnaires. Entrées figées sur chaque sous-pas ; les boucles sont itérées à chaque sous-pas.
 */
import type { DiagnosticAlert, Flowsheet, NodeResult, ProcessNode, SimulationResult, StreamState } from './schema';
import { LIBRARY } from './compounds';
import { integrate } from './numerics';
import { buildContext, evaluate, fullParams, globalBalance, links, type Links } from './flowsheet';
import { buildPlan, type Plan } from './graph';
import { solveSteady } from './solverSteady';
import { unitModel } from './units';
import { alert, type UnitContext } from './units/base';

const TRACER = 'traceur';
export type StartMode = 'permanent' | 'froid';
export interface DynInfo { result: SimulationResult; /** Temps caractéristique le plus court (s) */ horizon: number; /** Équipements réellement intégrés */ dynamic: string[]; reset: boolean }

interface Cell { y: number[]; h?: number }

export class DynamicSim {
  t = 0;
  private fs!: Flowsheet;
  private ctx!: UnitContext;
  private plan!: Plan;
  private link!: Links;
  private byId = new Map<string, ProcessNode>();
  private state: Record<string, Cell> = {};
  private streams: Record<string, StreamState> = {};
  private nodes: Record<string, NodeResult> = {};
  private C0: number | null = null;
  private lagged = 0;

  constructor(fs: Flowsheet, private mode: StartMode) { this.setup(fs); this.restart(); }

  private setup(fs: Flowsheet) {
    // Le traceur est toujours suivi : l'injecter ne change pas la dimension du problème
    this.fs = fs.compounds.some((c) => c.id === TRACER) ? fs : { ...fs, compounds: [...fs.compounds, LIBRARY.find((c) => c.id === TRACER)!] };
    this.ctx = buildContext(this.fs, [TRACER]); this.plan = buildPlan(fs.nodes, fs.edges); this.link = links(this.fs, this.ctx); this.byId = new Map(fs.nodes.map((n) => [n.id, n]));
  }
  private steady(): SimulationResult { return solveSteady(this.fs, {}, this.ctx); }
  restart(mode = this.mode) {
    this.mode = mode; this.t = 0; this.state = {}; this.C0 = null;
    const ss = this.steady();
    this.streams = { ...ss.streams }; this.nodes = {};
    this.sweep(0, 0, true, ss);
  }

  /** Nouveaux paramètres : l'état interne est conservé quand il garde un sens, sinon la simulation repart. */
  update(fs: Flowsheet): boolean {
    const ids = this.ctx.th.ids.join(), shape = (f: Flowsheet) => JSON.stringify([f.nodes.map((n) => [n.id, n.type, n.params.N]), f.edges.map((e) => [e.id, e.source, e.sourcePort, e.target, e.targetPort])]), before = shape(this.fs);
    this.setup(fs);
    if (this.ctx.th.ids.join() !== ids || shape(this.fs) !== before) { this.restart(); return true; }
    this.sweep(this.t, 0, false);
    return false;
  }

  /** Un passage sur le schéma ; h > 0 avance les états de h */
  private sweep(t: number, h: number, init: boolean, ss?: SimulationResult) {
    const { ctx, plan, link, fs } = this, tear = new Map(plan.tears.map((e) => [e.id, e])), start = this.state, passes = h > 0 && tear.size ? 12 : 1;
    for (let pass = 0; pass < passes; pass++) {
      const next: Record<string, Cell> = {};
      for (const id of plan.order) {
        const node = this.byId.get(id)!, model = unitModel(node.type), dyn = model.dynamic, inp = link.inlets(id, this.streams);
        const res = evaluate(node, model, inp, ctx, (p) => {
          if (!dyn || !dyn.applies(inp, p, ctx)) return model.solve(inp, p, ctx);
          let c = start[id];
          if (init || !c) c = { y: dyn.init(inp, p, ctx, ss?.nodes[id] ?? null, this.mode === 'froid') };
          let failed = false;
          if (h > 0) {
            const o = integrate((tt, y) => dyn.deriv(tt, y, inp, p, ctx), c.y, t, t + h, { rtol: 1e-4, atol: dyn.atol(c.y, p, ctx), stiff: dyn.stiff, h0: c.h ? Math.min(c.h, h) : h / 4, maxSteps: 4000 });
            failed = !o.ok || o.y.some((v) => !Number.isFinite(v)); c = failed ? c : { y: o.y, h: o.h };
          }
          next[id] = c;
          const r = dyn.output(t + h, c.y, inp, p, ctx);
          if (failed) r.alerts.push(alert('critique', 'RAIDE', 'Intégration interrompue : évolution trop rapide pour le pas demandé.'));
          return r;
        });
        this.nodes[id] = res;
        for (const e of fs.edges) if (e.source === id && !tear.has(e.id)) this.streams[e.id] = res.outlets[e.sourcePort] ?? ctx.th.empty();
      }
      this.state = next;
      // Courants de déchirure : substitution jusqu'à fermeture de la boucle
      let gap = 0;
      for (const e of plan.tears) {
        const a = this.streams[e.id], b = this.nodes[e.source].outlets[e.sourcePort] ?? ctx.th.empty(), F = Math.max(1e-12, a.m, b.m);
        gap = Math.max(gap, ...a.n.map((v, i) => (Math.abs(v - b.n[i]) * ctx.th.comps[i].M) / F), Math.abs(a.T - b.T) / 1000);
        this.streams[e.id] = b;
      }
      this.lagged = gap;
      if (gap < 1e-9) break;
      if (h === 0) break;
    }
  }

  horizon(): number {
    const fast: number[] = [], slow: number[] = [];
    for (const id of Object.keys(this.state)) { const n = this.byId.get(id)!, d = unitModel(n.type).dynamic!; const v = d.horizon(this.link.inlets(id, this.streams), fullParams(n), this.ctx); if (Number.isFinite(v) && v > 0) (n.type.startsWith('hx_') ? slow : fast).push(v); }
    return fast.length ? Math.min(...fast) : slow.length ? Math.min(...slow) : 0;
  }

  step(dt: number): SimulationResult {
    const H = this.horizon();
    if (!Object.keys(this.state).length) { this.t += dt; return this.snapshot(); }
    const n = Math.min(10, Math.max(1, Math.ceil(dt / (H / 150)))), h = dt / n;
    for (let i = 0; i < n; i++) { this.sweep(this.t, h, false); this.t += h; }
    return this.snapshot();
  }

  /** Impulsion de traceur à l'entrée d'un équipement (ou de tous ceux qui l'acceptent) : quantité assez faible pour ne pas perturber le procédé */
  /** Sans dose précisée : 10 ppm du volume. Au-delà de 1 %, le traceur n'est plus passif. */
  inject(nodeId?: string, moles?: number): string[] {
    const i = this.ctx.th.idx[TRACER], done: string[] = [];
    for (const [id, c] of Object.entries(this.state)) {
      const n = this.byId.get(id)!, d = unitModel(n.type).dynamic!;
      if ((nodeId && id !== nodeId) || !d.inject) continue;
      const inlet = this.link.inlets(id, this.streams).in, V = Number(fullParams(n).V ?? 0) || (d.horizon({ in: inlet }, fullParams(n), this.ctx) / 5) * inlet.QL, vm = this.ctx.th.comps[i].M / this.ctx.th.comps[i].rhoLiq, dose = moles ?? (1e-5 * V) / vm;
      if (!(dose > 0) || dose * vm > 0.01 * V) throw new Error(`Dose de traceur refusée : elle doit rester positive et sous 1 % du volume, soit ${((0.01 * V) / vm).toPrecision(3)} mol au plus.`);
      c.y = d.inject(c.y, i, dose, this.ctx); this.C0 = dose / V; done.push(id);
    }
    return done;
  }

  snapshot(): SimulationResult {
    const { fs, ctx, plan } = this, g = globalBalance(fs, this.nodes, this.streams), alerts: DiagnosticAlert[] = [], it = ctx.th.idx[TRACER];
    for (const [id, m] of Object.entries(this.link.missing)) alerts.push({ ...alert('attention', 'PORT_LIBRE', `${this.byId.get(id)?.name} : entrée non raccordée (${m.join(', ')}).`), nodeId: id });
    for (const n of fs.nodes) alerts.push(...(this.nodes[n.id]?.alerts ?? []));
    const { free: _f, ...balance } = g, tracer: Record<string, number> = {};
    if (this.C0) for (const [id, s] of Object.entries(this.streams)) if (s.QL + s.QV > 0) tracer[id] = Math.min(1, s.n[it] / (s.QL + s.QV) / this.C0);
    return { compIds: ctx.th.ids, streams: { ...this.streams }, nodes: { ...this.nodes }, converged: this.lagged < 1e-6, iterations: 0, residual: this.lagged, tearEdges: plan.tears.map((e) => e.id), cycles: plan.cycles, balance, alerts, time: this.t, ...(this.C0 ? { tracer } : {}) };
  }
  info(reset = false): DynInfo { return { result: this.snapshot(), horizon: this.horizon(), dynamic: Object.keys(this.state), reset }; }
}
