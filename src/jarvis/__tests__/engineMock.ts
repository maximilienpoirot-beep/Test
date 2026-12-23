/** Même API que le Web Worker, exécutée dans le processus de test : le vrai moteur, sans fil d'exécution séparé. */
import type { Flowsheet } from '../../engine/schema';
import { runRtd } from '../../engine/rtd';
import { DynamicSim, type StartMode } from '../../engine/solverDynamic';
import { solveSteady } from '../../engine/solverSteady';

let sim: DynamicSim | null = null;
const wrap = <T>(v: T) => Promise.resolve(structuredClone(v));
export const engine = {
  solveSteady: (fs: Flowsheet) => wrap(solveSteady(fs)), solveScenario: (fs: Flowsheet) => wrap(solveSteady(fs)), runRtdPulse: (fs: Flowsheet) => wrap(runRtd(fs)),
  dynStart: (fs: Flowsheet, mode: StartMode) => { sim = new DynamicSim(fs, mode); return wrap(sim.info(true)); }, dynUpdate: (fs: Flowsheet) => wrap(sim ? sim.info(sim.update(fs)) : null),
  stepDynamic: (dt: number) => wrap(sim ? sim.step(dt) : null), dynInject: async (id?: string, moles?: number) => (sim ? sim.inject(id, moles) : []), dynStop: async () => { sim = null; },
};
