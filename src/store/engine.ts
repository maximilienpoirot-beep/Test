import * as Comlink from 'comlink';
import type { EngineApi } from '../engine/worker';

export const engine = Comlink.wrap<EngineApi>(new Worker(new URL('../engine/worker.ts', import.meta.url), { type: 'module' }));
