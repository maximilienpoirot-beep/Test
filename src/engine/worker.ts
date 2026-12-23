/** Point d'entrée du Web Worker : seul lien entre le moteur et l'interface. */
import * as Comlink from 'comlink';
import type { Flowsheet, RtdResult, SimulationResult, StreamState } from './schema';
import { runRtd } from './rtd';
import { DynamicSim, type DynInfo, type StartMode } from './solverDynamic';
import { solveSteady } from './solverSteady';

let sim: DynamicSim | null = null;
let last: { key: string; streams: Record<string, StreamState> } | null = null;

const api = {
  solveSteady(fs: Flowsheet): SimulationResult {
    let r = solveSteady(fs, { guess: last?.streams });
    // Une reprise à chaud peut partir d'un état incompatible : on recommence alors de zéro
    if (!r.converged && last) r = solveSteady(fs);
    last = r.converged ? { key: r.compIds.join(), streams: r.streams } : null;
    return r;
  },
  /** Calcul d'une variante : ne touche ni à la reprise à chaud ni à la simulation affichée */
  solveScenario: (fs: Flowsheet): SimulationResult => solveSteady(fs),
  runRtdPulse: (fs: Flowsheet): RtdResult[] => runRtd(fs),
  dynStart(fs: Flowsheet, mode: StartMode): DynInfo { sim = new DynamicSim(fs, mode); return sim.info(true); },
  dynUpdate(fs: Flowsheet): DynInfo | null { return sim ? sim.info(sim.update(fs)) : null; },
  /** Avance de dt secondes simulées */
  stepDynamic(dt: number): SimulationResult | null { return sim ? sim.step(dt) : null; },
  dynInject(nodeId?: string, moles?: number): string[] { return sim ? sim.inject(nodeId, moles) : []; },
  dynStop() { sim = null; },
};
export type EngineApi = typeof api;
Comlink.expose(api);
