/**
 * Alertes proactives : traduit les diagnostics du solveur et quelques tendances en signaux, puis décide lesquels montrer.
 * Aucune horloge ni interface ici : l'instant est fourni par l'appelant.
 */
import { fullParams } from '../engine/flowsheet';
import type { Flowsheet, SimulationResult } from '../engine/schema';
import { fmt, show, showDuration } from '../ui/units';

export interface Signal {
  unitId: string | null;
  type: string;
  level: 'attention' | 'critique';
  message: string;
  /** Se déclenche à `value ≥ on`, ne se réarme que sous `off` */
  value: number; on: number; off: number;
}
export const signalKey = (s: Pick<Signal, 'unitId' | 'type'>) => `${s.unitId ?? ''}:${s.type}`;
export const LOOP_CODES = ['ACCUMULATION', 'NON_CONVERGE', 'RECYCLAGE'];
const RANK = { attention: 1, critique: 2 } as const;

/** Vitesse de montée en température, lissée, par équipement (simulation dynamique) */
export class ThermalTrend {
  private last = new Map<string, { t: number; T: number; rate: number }>();
  reset() { this.last.clear(); }
  update(r: SimulationResult): Record<string, { T: number; rate: number }> {
    if (r.time === undefined) { this.reset(); return {}; }
    const out: Record<string, { T: number; rate: number }> = {};
    for (const [id, n] of Object.entries(r.nodes)) {
      const T = Math.max(...n.visual.T), p = this.last.get(id), dt = p ? r.time - p.t : 0;
      if (p && dt < 0) { this.last.set(id, { t: r.time, T, rate: 0 }); continue; }
      const rate = p && dt > 0 ? 0.5 * p.rate + (0.5 * (T - p.T)) / dt : (p?.rate ?? 0);
      this.last.set(id, { t: r.time, T, rate }); out[id] = { T, rate };
    }
    return out;
  }
}

/** Signaux présents dans un résultat. `horizon` : durée naturelle de la simulation dynamique (s). */
export function detect(fs: Flowsheet, r: SimulationResult, trend: ReturnType<ThermalTrend['update']> = {}, horizon = 0): Signal[] {
  const by = new Map<string, Signal>(), put = (s: Signal) => { const k = signalKey(s), o = by.get(k); if (!o || RANK[s.level] > RANK[o.level]) by.set(k, s); };
  // Une alerte de boucle ne désigne pas d'équipement : on la rattache à la purge, seul organe qui la règle
  const loop = new Set(r.cycles.flat()), purge = fs.nodes.find((n) => n.type === 'splitter' && loop.has(n.id))?.id ?? null;
  for (const a of r.alerts) if (a.level !== 'info') put({ unitId: a.nodeId ?? (LOOP_CODES.includes(a.code) ? purge : null), type: a.code, level: a.level, message: a.message, value: 1, on: 1, off: 1 });
  for (const n of fs.nodes) {
    const q = r.nodes[n.id], { flood } = q?.visual ?? {};
    if (!q) continue;
    if (flood !== undefined) {
      // Vitesse limite d'un ballon : entraînement de gouttes ; d'une colonne : engorgement
      const type = n.type === 'flash_vl' ? 'ENTRAINEMENT' : 'ENGORGEMENT', seen = by.get(signalKey({ unitId: n.id, type }));
      by.set(signalKey({ unitId: n.id, type }), { unitId: n.id, type, level: seen?.level ?? 'attention', message: seen?.message ?? `${show(flood, 'fraction')} de la vitesse limite : l'${type === 'ENGORGEMENT' ? 'engorgement' : 'entraînement'} approche.`, value: seen ? Math.max(flood, 0.85) : flood, on: 0.85, off: 0.8 });
    }
    const act = q.metrics.find((m) => m.key === 'act');
    if (act) put({ unitId: n.id, type: 'DESACTIVATION', level: 'attention', message: `Activité moyenne du catalyseur à ${show(act.value, 'fraction')}.`, value: 1 - act.value, on: 0.2, off: 0.15 });
    const lim = fullParams(n).Tmax, w = trend[n.id];
    if (w && typeof lim === 'number' && w.rate > 0 && w.T < lim) {
      const window = horizon / 20, eta = (lim - w.T) / w.rate;
      // En dessous de 2 K sur la fenêtre, la pente n'est que du bruit
      if (w.rate * window > 2) put({ unitId: n.id, type: 'DERIVE_THERMIQUE', level: 'attention', message: `La température monte de ${fmt(w.rate * 60)} K/min : à ce rythme, la limite de ${show(lim, 'temperature')} serait atteinte dans ${showDuration(eta)}.`, value: window / eta, on: 1, off: 0.5 });
    }
  }
  const err = Math.max(r.balance.errM, r.balance.errH);
  // Une boucle qui n'a pas convergé ou qui accumule a déjà son alerte, plus précise
  if (r.converged && ![...by.values()].some((s) => LOOP_CODES.includes(s.type))) put({ unitId: null, type: 'BILAN', level: err > 1e-2 ? 'critique' : 'attention', message: `Le bilan ne se ferme pas : écart relatif de ${fmt(err)}.`, value: err, on: 1e-5, off: 1e-6 });
  return [...by.values()];
}

export interface MonitorOptions { /** Délai minimal entre deux alertes du même type sur le même équipement */ cooldownMs?: number; /** Durée de calme exigée avant réarmement */ rearmMs?: number }
interface Track { armed: boolean; firedAt: number; rank: number; clearSince: number | null }

/** Anti-répétition : réarmement par hystérésis, délai minimal, une seule alerte montrée à la fois, la plus grave d'abord. */
export class ProactiveMonitor {
  readonly cooldownMs: number;
  readonly rearmMs: number;
  private track = new Map<string, Track>();
  private queue: Signal[] = [];
  active: Signal | null = null;
  constructor({ cooldownMs = 25_000, rearmMs = 3_000 }: MonitorOptions = {}) { this.cooldownMs = cooldownMs; this.rearmMs = rearmMs; }
  get waiting() { return this.queue.length; }
  reset() { this.track.clear(); this.queue = []; this.active = null; }

  update(signals: Signal[], now: number): Signal | null {
    const live = new Map(signals.map((s) => [signalKey(s), s]));
    for (const k of new Set([...live.keys(), ...this.track.keys()])) {
      const s = live.get(k), t = this.track.get(k) ?? { armed: true, firedAt: -Infinity, rank: 0, clearSince: null };
      this.track.set(k, t);
      if (s && s.value >= s.on) {
        t.clearSince = null;
        // Une aggravation passe outre le délai
        const worse = RANK[s.level] > t.rank;
        if (worse || (t.armed && now - t.firedAt >= this.cooldownMs)) { this.drop(k); this.queue.push(s); Object.assign(t, { armed: false, firedAt: now, rank: RANK[s.level] }); }
      } else if (!s || s.value < s.off) {
        t.clearSince ??= now;
        if (now - t.clearSince >= this.rearmMs) { t.armed = true; t.rank = now - t.firedAt >= this.cooldownMs ? 0 : t.rank; }
        this.drop(k);
      } else t.clearSince = null;
    }
    // Les alertes encore affichées gardent des chiffres à jour
    const fresh = (s: Signal) => live.get(signalKey(s)) ?? s;
    this.queue = this.queue.map(fresh).sort((a, b) => RANK[b.level] - RANK[a.level]);
    if (this.active) this.active = fresh(this.active);
    return this.next();
  }
  dismiss(): Signal | null { this.active = null; return this.next(); }
  private drop(k: string) { this.queue = this.queue.filter((s) => signalKey(s) !== k); if (this.active && signalKey(this.active) === k) this.active = null; }
  private next(): Signal | null {
    const top = this.queue[0];
    if (top && (!this.active || RANK[top.level] > RANK[this.active.level])) { this.queue.shift(); if (this.active) this.queue.push(this.active); this.active = top; }
    return this.active;
  }
}
