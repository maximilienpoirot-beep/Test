/** Registre des opérations unitaires. */
import type { UnitType } from '../schema';
import type { UnitModel } from './base';
import { feed, mixer, product, pump, splitter, valve } from './basic';
import { bioreactor } from './bioreactor';
import { cstr, cstrCascade } from './cstr';
import { fixedBed } from './fixedBed';
import { fluidizedBed } from './fluidBed';
import { pfr } from './pfr';
import { semiBatch } from './semiBatch';
import { flashVl } from './flash';
import { cipLine } from './cip';
import { distillationTrays } from './distillation';
import { evaporator } from './evaporator';
import { withFouling } from './fouling';
import { airCooler, hxPlate, hxShellTube, reboilerCondenser } from './hxOthers';
import { decanter, filter, hydrocyclone } from './mechanical';
import { packedColumn } from './packed';
import { hxDoublePipe } from './hxDoublePipe';

const ALL: UnitModel[] = [
  cstr, cstrCascade, pfr, fixedBed, semiBatch, fluidizedBed, bioreactor,
  withFouling(hxDoublePipe), withFouling(hxShellTube), withFouling(hxPlate), airCooler, reboilerCondenser,
  flashVl, distillationTrays, packedColumn, decanter, hydrocyclone, evaporator, filter,
  feed, product, mixer, splitter, pump, valve, cipLine,
];

const registry = new Map<UnitType, UnitModel>(ALL.map((u) => [u.type, u]));
export const UNIT_MODELS = ALL;
export function unitModel(t: UnitType): UnitModel {
  const u = registry.get(t);
  if (!u) throw new Error(`Opération unitaire non disponible : ${t}`);
  return u;
}
