import { describe, expect, it } from 'vitest';
import { PRESETS } from '../presets';
import { UNIT_MODELS } from '../units';
import { defaults } from '../units/base';
import { geometryOf } from '../../scene3d/geometry';
import { buildPlant } from '../../scene3d/layout';

describe('implantation 3D', () => {
  it('chaque port du modèle a une position dans le gabarit 3D', () => {
    for (const m of UNIT_MODELS) expect(Object.keys(geometryOf(m.type, defaults(m)).ports).sort(), m.type).toEqual(m.ports.map((p) => p.id).sort());
  });
  it.each(PRESETS.map((p) => [p.id, p] as const))('%s : aucun équipement superposé, tuyaux orthogonaux hors des appareils', (_id, p) => {
    const { units, routes } = buildPlant(p.flowsheet);
    expect(routes.length).toBe(p.flowsheet.edges.length);
    for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) {
      const a = units[i], b = units[j];
      expect(Math.abs(a.x - b.x) >= (a.geo.w + b.geo.w) / 2 || Math.abs(a.z - b.z) >= (a.geo.d + b.geo.d) / 2, `${a.name} / ${b.name}`).toBe(true);
    }
    for (const r of routes) for (let i = 1; i < r.pts.length; i++) {
      const [s, t] = [r.pts[i - 1], r.pts[i]];
      expect([0, 1, 2].filter((k) => Math.abs(s[k] - t[k]) > 1e-6).length).toBe(1);
      if (i === 1 || i === r.pts.length - 1) continue;
      for (const u of units) {
        const lo = [u.x - u.geo.w / 2, 0, u.z - u.geo.d / 2], hi = [u.x + u.geo.w / 2, u.geo.h, u.z + u.geo.d / 2];
        expect([0, 1, 2].every((k) => Math.max(s[k], t[k]) > lo[k] + 1e-6 && Math.min(s[k], t[k]) < hi[k] - 1e-6), `${r.id} traverse ${u.name}`).toBe(false);
      }
    }
  });
});
