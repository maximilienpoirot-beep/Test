/**
 * Logique des gestes : repères de la main → actions. Aucune caméra, aucun DOM : l'instant et le tir de rayon sont fournis.
 * Repères attendus dans le repère miroir (x vers la droite de l'utilisateur), corrigés du format de l'image.
 */
export interface Pt { x: number; y: number }
export type Gesture = 'aucun' | 'index' | 'main' | 'pincement' | 'poing';
export type HandAction =
  | { kind: 'curseur'; x: number; y: number; target: string | null } | { kind: 'curseur-off' } | { kind: 'choix'; id: string }
  | { kind: 'orbite'; azimuth: number; polar: number } | { kind: 'zoom'; fraction: number } | { kind: 'recentrage' };
export const GESTURE_LABEL: Record<Gesture, string> = { aucun: 'Aucun geste', index: 'Index : viser', main: 'Main ouverte : tourner', pincement: 'Pincement : zoomer', poing: 'Poing : recentrer' };

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
/** Articulation intermédiaire et bout de chaque doigt, de l'index à l'auriculaire */
const FINGERS = [[6, 8], [10, 12], [14, 16], [18, 20]] as const;

export function classify(p: Pt[], previous: Gesture = 'aucun'): Gesture {
  const palm = dist(p[0], p[9]);
  if (p.length < 21 || palm < 1e-3) return 'aucun';
  const up = FINGERS.map(([mid, tip]) => dist(p[tip], p[0]) > 1.12 * dist(p[mid], p[0])), folded = FINGERS.map(([mid, tip]) => dist(p[tip], p[0]) < 1.02 * dist(p[mid], p[0]));
  // Seuil plus large pour garder un pincement que pour l'établir ; l'index replié dans un poing n'en est pas un
  if (dist(p[4], p[8]) / palm < (previous === 'pincement' ? 0.45 : 0.28) && dist(p[8], p[5]) / palm > 0.5) return 'pincement';
  if (up.every(Boolean)) return 'main';
  if (up[0] && folded.slice(1).every(Boolean)) return 'index';
  return folded.every(Boolean) ? 'poing' : 'aucun';
}

export const TUNING = {
  /** Poids de la nouvelle mesure dans la moyenne glissante */ ema: 0.45, /** Confiance minimale du détecteur */ score: 0.6,
  /** Un geste doit tenir ce temps avant d'être reconnu */ settleMs: 120, /** Main perdue : délai avant de tout relâcher */ lostMs: 300,
  indexMs: 400, fistMs: 500, dwellMs: 700, cooldownMs: 1200, /** Déplacement ignoré, en fraction de l'image */ dead: 0.012,
  /** Déplacement du curseur exigé entre deux choix */ rearm: 0.25, orbit: 2.6, zoom: 2.2,
};

export class HandEngine {
  gesture: Gesture = 'aucun';
  points: Pt[] | null = null;
  private readonly pick: (x: number, y: number) => string | null;
  private candidate: Gesture = 'aucun'; private candidateAt = 0; private since = 0; private seen = -Infinity;
  private anchor: Pt | null = null; private cursor = false; private target: string | null = null; private targetAt = 0; private spot: Pt | null = null; private quietUntil = -Infinity; private fired = false;
  constructor(pick: (x: number, y: number) => string | null) { this.pick = pick; }

  update(raw: Pt[] | null, score: number, now: number): HandAction[] {
    if (!raw || raw.length < 21 || score < TUNING.score) {
      if (now - this.seen <= TUNING.lostMs) return [];
      this.points = null; this.candidate = 'aucun';
      return this.change('aucun', now);
    }
    const old = now - this.seen <= TUNING.lostMs ? this.points : null, k = TUNING.ema;
    this.seen = now;
    const p = this.points = old ? raw.map((q, i) => ({ x: old[i].x + k * (q.x - old[i].x), y: old[i].y + k * (q.y - old[i].y) })) : raw.map(({ x, y }) => ({ x, y }));
    const g = classify(p, this.gesture);
    if (g !== this.candidate) { this.candidate = g; this.candidateAt = now; }
    const out = this.candidate !== this.gesture && now - this.candidateAt >= TUNING.settleMs ? this.change(this.candidate, this.candidateAt) : [];
    // Pendant une transition, le geste précédent n'agit plus
    if (this.candidate !== this.gesture) return out;
    const held = now - this.since;
    if (g === 'index' && held >= TUNING.indexMs) out.push(...this.aim(p[8], now));
    else if (g === 'main') { const d = this.move({ x: (p[0].x + p[9].x) / 2, y: (p[0].y + p[9].y) / 2 }); if (d) out.push({ kind: 'orbite', azimuth: -TUNING.orbit * d.x, polar: -TUNING.orbit * 0.6 * d.y }); }
    else if (g === 'pincement') { const d = this.move({ x: 0, y: (p[4].y + p[8].y) / 2 }); if (d) out.push({ kind: 'zoom', fraction: Math.max(-0.25, Math.min(0.25, -TUNING.zoom * d.y)) }); }
    else if (g === 'poing' && held >= TUNING.fistMs && !this.fired && now >= this.quietUntil) { this.fired = true; this.quietUntil = now + TUNING.cooldownMs; out.push({ kind: 'recentrage' }); }
    return out;
  }
  private change(g: Gesture, at: number): HandAction[] {
    if (g === this.gesture) return [];
    const off = this.cursor;
    this.gesture = g; this.since = at; this.anchor = null; this.fired = false; this.cursor = false; this.target = null; this.spot = null;
    return off ? [{ kind: 'curseur-off' }] : [];
  }
  /** Zone morte « en laisse » : l'ancre ne suit que ce qui dépasse, le mouvement reste continu */
  private move(c: Pt): Pt | null {
    const a = (this.anchor ??= c), d = dist(a, c);
    if (d <= TUNING.dead) return null;
    const f = 1 - TUNING.dead / d, m = { x: (c.x - a.x) * f, y: (c.y - a.y) * f };
    this.anchor = { x: a.x + m.x, y: a.y + m.y };
    return m;
  }
  private aim(tip: Pt, now: number): HandAction[] {
    // Le centre de l'image couvre toute la scène : pas besoin de tendre le bras jusqu'au bord
    const span = (v: number, a: number, b: number) => Math.max(-1, Math.min(1, (2 * (v - a)) / (b - a) - 1)), x = span(tip.x, 0.2, 0.8), y = -span(tip.y, 0.12, 0.72), id = this.pick(x, y);
    this.cursor = true;
    if (id !== this.target) { this.target = id; this.targetAt = now; }
    // Un choix déplace la caméra sous un doigt immobile : il faut bouger pour choisir à nouveau
    if (this.spot && dist(this.spot, { x, y }) > TUNING.rearm) { this.spot = null; this.targetAt = now; }
    const out: HandAction[] = [{ kind: 'curseur', x, y, target: id }];
    if (id && !this.spot && now - this.targetAt >= TUNING.dwellMs && now >= this.quietUntil) { this.spot = { x, y }; this.quietUntil = now + TUNING.cooldownMs; out.push({ kind: 'choix', id }); }
    return out;
  }
}
