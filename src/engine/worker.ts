/** Point d'entrée du Web Worker : seul lien entre le moteur et l'interface. */
import * as Comlink from 'comlink';
import type { Flowsheet, SimulationResult, StreamState } from './schema';
import { solveSteady } from './solverSteady';

let last: { key: string; streams: Record<string, StreamState> } | null = null;

const api = {
  solveSteady(fs: Flowsheet): SimulationResult {
    let r = solveSteady(fs, { guess: last?.streams });
    // Une reprise à chaud peut partir d'un état incompatible : on recommence alors de zéro
    if (!r.converged && last) r = solveSteady(fs);
    last = r.converged ? { key: r.compIds.join(), streams: r.streams } : null;
    return r;
  },
};
export type EngineApi = typeof api;
Comlink.expose(api);
