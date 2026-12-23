/** Registre des opérations unitaires. */
import type { UnitType } from '../schema';
import type { UnitModel } from './base';
import { feed, mixer, product, pump, splitter, valve } from './basic';
import { cstr, cstrCascade } from './cstr';
import { flashVl } from './flash';
import { hxDoublePipe } from './hxDoublePipe';

const ALL: UnitModel[] = [feed, product, mixer, splitter, pump, valve, cstr, cstrCascade, hxDoublePipe, flashVl];

const registry = new Map<UnitType, UnitModel>(ALL.map((u) => [u.type, u]));
export const UNIT_MODELS = ALL;
export function unitModel(t: UnitType): UnitModel {
  const u = registry.get(t);
  if (!u) throw new Error(`Opération unitaire non disponible : ${t}`);
  return u;
}
