/** Distribution des temps de séjour : impulsion de Dirac dans un réseau de compartiments agités en série, avec court-circuit. */
import type { Flowsheet, RtdResult, SimulationResult } from './schema';
import { sum } from './numerics';
import { buildContext, fullParams, links } from './flowsheet';
import { solveSteady } from './solverSteady';
import { unitModel } from './units';
import type { RtdNetwork } from './units/base';

export function rtdOf(nodeId: string, { volumes, Q, bypass, Vtotal }: RtdNetwork, points = 400): RtdResult {
  const q = Q * (1 - bypass), k = volumes.length, lam = volumes.map((v) => q / v), Va = sum(volumes), Neff = (Va * Va) / sum(volumes.map((v) => v * v)), tEnd = (Va / q) * (1 + 12 / Math.sqrt(Neff));
  // RK4 sur dc_j/dt = λ_j (c_{j-1} - c_j), c = moles par compartiment, pour une mole injectée
  const sub = Math.max(1, Math.ceil((Math.max(...lam) * tEnd) / points / 0.5)), h = tEnd / points / sub;
  const f = (c: number[]) => { const d = new Array<number>(k); for (let j = 0; j < k; j++) d[j] = (j ? lam[j - 1] * c[j - 1] : 0) - lam[j] * c[j]; return d; };
  const ax = (c: number[], a: number, d: number[]) => c.map((v, i) => v + a * d[i]);
  let c = new Array<number>(k).fill(0), area = bypass, m1 = 0, m2 = 0, out = 0;
  c[0] = 1;
  const t = [0], E = [(1 - bypass) * lam[k - 1] * c[k - 1]], F = [bypass];
  for (let i = 1; i <= points; i++) {
    for (let s = 0; s < sub; s++) { const a = f(c), b = f(ax(c, h / 2, a)), d = f(ax(c, h / 2, b)), g = f(ax(c, h, d)); c = c.map((v, j) => v + (h / 6) * (a[j] + 2 * b[j] + 2 * d[j] + g[j])); }
    const e1 = lam[k - 1] * c[k - 1], ti = i * sub * h, tp = ti - sub * h;
    // Fraction sortie = moles disparues du réseau : aire exacte, sans erreur de quadrature
    const left = 1 - sum(c), dF = left - out, tm = (ti + tp) / 2;
    out = left; m1 += tm * dF; m2 += tm * tm * dF;
    t.push(ti); E.push((1 - bypass) * e1); F.push(bypass + (1 - bypass) * out);
  }
  area = bypass + (1 - bypass) * out;
  const tMean = (1 - bypass) * m1, variance = (1 - bypass) * m2 - tMean * tMean;
  // Queue sans intérêt graphique : on coupe quand 99,9 % du traceur est sorti
  const cut = Math.max(20, F.findIndex((v) => v > 0.999) + 1) || t.length;
  return { nodeId, t: t.slice(0, cut), E: E.slice(0, cut), F: F.slice(0, cut), tMean, variance, tau: Vtotal / Q, area };
}

/** DTS de chaque équipement qui en possède une, aux débits du résultat donné */
export function runRtd(fs: Flowsheet, given?: SimulationResult): RtdResult[] {
  const ctx = buildContext(fs), res = given && given.compIds.join() === ctx.th.ids.join() ? given : solveSteady(fs, {}, ctx), link = links(fs, ctx), list: RtdResult[] = [];
  for (const n of fs.nodes) {
    const m = unitModel(n.type), r = res.nodes[n.id];
    if (!m.rtd || !r) continue;
    try { const net = m.rtd(link.inlets(n.id, res.streams), fullParams(n), ctx, r); if (net && net.Q > 0 && net.Vtotal > 0 && net.volumes.every((v) => v > 0)) list.push(rtdOf(n.id, net)); } catch { /* équipement à l'arrêt : pas de DTS */ }
  }
  return list;
}
