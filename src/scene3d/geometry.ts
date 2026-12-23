/** Gabarits des équipements : encombrement et position des ports dans le repère local (base à y = 0). Dimensions schématiques. */
import type { Params, UnitType } from '../engine/schema';

export type V3 = [number, number, number];
export interface PortAt { p: V3; d: V3 }
export interface Geo { w: number; h: number; d: number; ports: Record<string, PortAt> }

const at = (x: number, y: number, z: number, d: 'l' | 'r' | 'u' | 'f' | 'b'): PortAt =>
  ({ p: [x, y, z], d: d === 'l' ? [-1, 0, 0] : d === 'r' ? [1, 0, 0] : d === 'u' ? [0, 1, 0] : d === 'f' ? [0, 0, 1] : [0, 0, -1] });
const num = (p: Params, k: string, d: number) => (typeof p[k] === 'number' ? (p[k] as number) : d);

/** Nombre de cuves ou d'effets réellement dessinés */
export const shownTanks = (p: Params) => Math.min(8, Math.max(1, Math.round(num(p, 'N', 3))));
export const shownEffects = (p: Params) => Math.min(6, Math.max(1, Math.round(num(p, 'N', 3))));
export const TANK_PITCH = 1.35, EFFECT_PITCH = 2;
/** Colonne à plateaux : hauteur de la zone de contact et position de l'alimentation */
export const trayZone = (p: Params) => { const N = Math.max(2, Math.round(num(p, 'N', 12))), H = Math.min(6.4, Math.max(2.6, N * 0.27)), f = Math.min(N, Math.max(1, Math.round(num(p, 'feed', Math.ceil(N / 2))))); return { N, H, y0: 1.1, yFeed: 1.1 + H * (1 - (f - 0.5) / N) }; };

export function geometryOf(type: UnitType, p: Params): Geo {
  switch (type) {
    case 'feed': return { w: 1.5, h: 2, d: 1.5, ports: { out: at(0.75, 0.6, 0, 'r') } };
    case 'product': return { w: 1.5, h: 2, d: 1.5, ports: { in: at(-0.75, 0.6, 0, 'l') } };
    case 'mixer': return { w: 0.9, h: 1.5, d: 0.9, ports: { in1: at(-0.42, 1.1, 0, 'l'), in2: at(0, 1.1, 0.42, 'f'), in3: at(0, 1.1, -0.42, 'b'), out: at(0.42, 1.1, 0, 'r') } };
    case 'splitter': return { w: 0.9, h: 1.5, d: 0.9, ports: { in: at(-0.42, 1.1, 0, 'l'), out1: at(0, 1.1, -0.42, 'b'), out2: at(0.42, 1.1, 0, 'r') } };
    case 'pump_compressor': return { w: 1.7, h: 1.5, d: 1, ports: { in: at(-0.85, 0.75, 0, 'l'), out: at(-0.4, 1.4, 0, 'u') } };
    case 'valve': return { w: 0.9, h: 1.6, d: 0.6, ports: { in: at(-0.45, 1, 0, 'l'), out: at(0.45, 1, 0, 'r') } };
    case 'cstr': return { w: 2.3, h: 4, d: 2.3, ports: { in: at(-1.12, 2.5, 0, 'l'), out: at(1.12, 1, 0, 'r') } };
    case 'cstr_cascade': { const k = shownTanks(p), w = k * TANK_PITCH; return { w: w + 0.2, h: 3.4, d: 1.4, ports: { in: at(-w / 2 - 0.05, 2.3, 0, 'l'), out: at(w / 2 + 0.05, 1, 0, 'r') } }; }
    case 'pfr': return { w: 5.6, h: 1.9, d: 1, ports: { in: at(-2.8, 1.2, 0, 'l'), out: at(2.8, 1.2, 0, 'r') } };
    case 'fixed_bed': return { w: 1.9, h: 4.9, d: 1.9, ports: { in: at(0, 4.85, 0, 'u'), out: at(0.9, 0.75, 0, 'r') } };
    case 'semi_batch': return { w: 2.3, h: 4, d: 2.3, ports: { charge: at(-1.12, 2.5, 0, 'l'), dose: at(-0.55, 3.2, 0.3, 'u'), out: at(1.12, 1, 0, 'r') } };
    case 'fluidized_bed': return { w: 2, h: 4.7, d: 2, ports: { in: at(-0.95, 0.7, 0, 'l'), out: at(0, 4.65, 0, 'u') } };
    case 'bioreactor': return { w: 2.3, h: 4, d: 2.3, ports: { liq: at(-1.12, 2.5, 0, 'l'), gaz: at(0, 0.75, 1.1, 'f'), out: at(1.12, 1, 0, 'r'), event: at(0.55, 3.2, 0, 'u') } };
    case 'hx_double_pipe': {
      const co = p.config === 'co', a = at(-2, 1.75, 0, 'u'), b = at(2, 1.75, 0, 'u');
      return { w: 5.4, h: 1.8, d: 1, ports: { hin: at(-2.7, 1.2, 0, 'l'), hout: at(2.7, 1.2, 0, 'r'), cin: co ? a : b, cout: co ? b : a } };
    }
    case 'hx_shell_tube': return { w: 5.4, h: 2.6, d: 1.7, ports: { hin: at(-2.2, 2.4, 0, 'u'), hout: at(-2.7, 1.15, 0, 'l'), cin: at(1.7, 1.5, 0.8, 'f'), cout: at(-1.2, 2.4, 0, 'u') } };
    case 'hx_plate': return { w: 2.4, h: 2.8, d: 1.5, ports: { hin: at(-1.2, 2.2, -0.4, 'l'), hout: at(-1.2, 0.7, -0.4, 'l'), cin: at(-1.2, 0.7, 0.4, 'l'), cout: at(-1.2, 2.2, 0.4, 'l') } };
    case 'air_cooler': return { w: 4.4, h: 3.1, d: 2.6, ports: { in: at(-2.2, 2.7, 0, 'l'), out: at(2.2, 2.5, 0, 'r') } };
    case 'reboiler_condenser': return { w: 4, h: 4.3, d: 1.5, ports: { hin: at(-2, 1, 0, 'l'), hout: at(2, 1, 0, 'r'), cin: at(2, 3.5, 0, 'r'), cout: at(-2, 3.5, 0, 'l') } };
    case 'flash_vl': return { w: 1.7, h: 4.1, d: 1.7, ports: { in: at(-0.8, 2.3, 0, 'l'), vap: at(0, 4.05, 0, 'u'), liq: at(0.8, 0.95, 0, 'r') } };
    case 'distillation_trays': { const z = trayZone(p); return { w: 3.6, h: z.H + 2.6, d: 1.6, ports: { in: at(-0.95, z.yFeed, 0, 'l'), dist: at(1.8, z.H + 1.45, 0, 'r'), res: at(1.8, 0.7, 0, 'r') } }; }
    case 'packed_column': return { w: 1.7, h: 6.7, d: 1.7, ports: { gin: at(-0.8, 1.05, 0, 'l'), lin: at(-0.8, 5.7, 0, 'l'), gout: at(0, 6.65, 0, 'u'), lout: at(0.8, 0.8, 0, 'r') } };
    case 'decanter_ll': return { w: 4.4, h: 2.5, d: 1.7, ports: { in: at(-2.2, 1.4, 0, 'l'), leger: at(2.2, 1.85, 0, 'r'), lourd: at(1.4, 1.4, 0.8, 'f') } };
    case 'hydrocyclone': return { w: 1.8, h: 4.2, d: 1.8, ports: { in: at(-0.85, 3.1, 0.45, 'l'), over: at(0, 4.15, 0, 'u'), under: at(0.85, 0.5, 0, 'r') } };
    case 'evaporator_multi_effect': {
      const k = shownEffects(p), w = k * EFFECT_PITCH, h = w / 2 + 0.1;
      return { w: w + 0.4, h: 4.3, d: 1.6, ports: { in: at(-h, 2.9, 0.3, 'l'), vapc: at(-h, 1.5, -0.2, 'l'), conc: at(h, 0.8, 0.2, 'r'), buee: at(w / 2 - EFFECT_PITCH / 2, 4.25, 0, 'u'), cond: at(h, 1.5, -0.4, 'r') } };
    }
    case 'filter': return { w: 3.8, h: 2.3, d: 1.7, ports: { in: at(-1.9, 1.3, 0, 'l'), filtrat: at(1.9, 0.9, 0, 'r'), gateau: at(0, 0.35, 0.85, 'f') } };
    case 'cip_line': return { w: 5, h: 3, d: 2, ports: { eau: at(-1.6, 2.95, 0, 'u'), soude: at(0, 2.95, 0, 'u'), acide: at(1.6, 2.95, 0, 'u'), out: at(2.5, 0.5, 0.6, 'r') } };
  }
}
