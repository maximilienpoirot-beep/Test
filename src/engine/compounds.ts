/** Bibliothèque de composés. Sources : corrélations d'Antoine et Cp usuelles (Reid, Prausnitz, Poling ; NIST), valeurs arrondies. */
import type { ComponentSpec } from './schema';
import { molarMass } from './formula';

type Cp = [number, number, number, number];
interface Base { rho: number; mu: number; lam: number; cpL: number; color: string; ll?: 'aqueuse' | 'organique' }

const mass = (f: string) => molarMass(f) ?? 0.1;

/** Antoine fourni en mmHg/°C, converti en Pa/K. */
function cond(id: string, name: string, formula: string, ant: [number, number, number, number, number], Tb: number, dHvap: number, cpGas: Cp, b: Base): ComponentSpec {
  return {
    id, name, formula, M: mass(formula), kind: 'condensable',
    antoine: { A: ant[0] + Math.log10(133.322368), B: ant[1], C: ant[2] - 273.15, Tmin: ant[3] + 273.15, Tmax: ant[4] + 273.15 },
    cpLiq: [b.cpL, 0, 0, 0], cpGas, Tb, dHvap, rhoLiq: b.rho, muLiq: b.mu, lambdaLiq: b.lam, llPhase: b.ll ?? 'organique', color: b.color,
  };
}
function gas(id: string, name: string, formula: string, H298: number, dHsol: number, cpGas: Cp, color: string): ComponentSpec {
  return {
    id, name, formula, M: mass(formula), kind: 'gaz', henry: { H298, dHsol },
    cpLiq: cpGas, cpGas, Tb: 100, dHvap: 0, rhoLiq: 1000, muLiq: 2e-4, lambdaLiq: 0.15, llPhase: 'aqueuse', color,
  };
}
function heavy(id: string, name: string, formula: string, b: Base, kind: 'lourd' | 'solide' = 'lourd'): ComponentSpec {
  return {
    id, name, formula, M: mass(formula), kind,
    cpLiq: [b.cpL, 0, 0, 0], cpGas: [b.cpL, 0, 0, 0], Tb: 1500, dHvap: 1e5,
    rhoLiq: b.rho, muLiq: b.mu, lambdaLiq: b.lam, llPhase: b.ll ?? 'aqueuse', color: b.color,
  };
}

export const LIBRARY: ComponentSpec[] = [
  cond('eau', 'Eau', 'H2O', [8.07131, 1730.63, 233.426, 1, 100], 373.15, 40660, [32.24, 1.924e-3, 1.055e-5, -3.596e-9], { rho: 997, mu: 8.9e-4, lam: 0.607, cpL: 75.3, color: '#3b82f6', ll: 'aqueuse' }),
  cond('ethanol', 'Éthanol', 'C2H6O', [8.20417, 1642.89, 230.3, -57, 80], 351.4, 38560, [9.014, 0.2141, -8.39e-5, 1.373e-9], { rho: 785, mu: 1.08e-3, lam: 0.167, cpL: 118, color: '#8b5cf6', ll: 'aqueuse' }),
  cond('methanol', 'Méthanol', 'CH4O', [8.08097, 1582.271, 239.726, 15, 100], 337.8, 35210, [21.15, 0.07092, 2.587e-5, -2.852e-8], { rho: 787, mu: 5.5e-4, lam: 0.2, cpL: 81.1, color: '#a855f7', ll: 'aqueuse' }),
  cond('acetone', 'Acétone', 'C3H6O', [7.11714, 1210.595, 229.664, -13, 55], 329.3, 29100, [6.301, 0.2606, -1.253e-4, 2.038e-8], { rho: 784, mu: 3.1e-4, lam: 0.161, cpL: 126, color: '#ec4899' }),
  cond('benzene', 'Benzène', 'C6H6', [6.90565, 1211.033, 220.79, 8, 103], 353.24, 30720, [-33.92, 0.4739, -3.017e-4, 7.13e-8], { rho: 873, mu: 6.0e-4, lam: 0.141, cpL: 138, color: '#f59e0b' }),
  cond('toluene', 'Toluène', 'C7H8', [6.95464, 1344.8, 219.482, 6, 137], 383.78, 33180, [-24.35, 0.5125, -2.765e-4, 4.911e-8], { rho: 862, mu: 5.6e-4, lam: 0.131, cpL: 163, color: '#d97706' }),
  cond('cyclohexane', 'Cyclohexane', 'C6H12', [6.84498, 1203.526, 222.863, 7, 81], 353.87, 29970, [-54.54, 0.6113, -2.523e-4, 1.321e-8], { rho: 774, mu: 8.9e-4, lam: 0.123, cpL: 159, color: '#84cc16' }),
  cond('acide_acetique', 'Acide acétique', 'C2H4O2', [7.38782, 1533.313, 222.309, 17, 118], 391.1, 23700, [4.84, 0.2549, -1.753e-4, 4.949e-8], { rho: 1043, mu: 1.13e-3, lam: 0.158, cpL: 125, color: '#ef4444', ll: 'aqueuse' }),
  cond('acetate_ethyle', "Acétate d'éthyle", 'C4H8O2', [7.10179, 1244.951, 217.881, 16, 76], 350.2, 31940, [7.235, 0.4072, -2.092e-4, 2.855e-8], { rho: 895, mu: 4.2e-4, lam: 0.144, cpL: 170, color: '#14b8a6' }),
  cond('oxyde_propylene', 'Oxyde de propylène', 'C3H6O', [7.06492, 1113.6, 232, -48, 67], 307.05, 27350, [-8.457, 0.3257, -1.989e-4, 4.823e-8], { rho: 823, mu: 2.8e-4, lam: 0.13, cpL: 122, color: '#f43f5e' }),
  heavy('propylene_glycol', 'Propylène glycol', 'C3H8O2', { rho: 1033, mu: 0.042, lam: 0.2, cpL: 190, color: '#0d9488' }),
  cond('styrene', 'Styrène (monomère)', 'C8H8', [7.14016, 1574.51, 224.087, 32, 145], 418.3, 36800, [-28.25, 0.6159, -4.023e-4, 9.935e-8], { rho: 900, mu: 7.0e-4, lam: 0.137, cpL: 183, color: '#f97316' }),
  heavy('polystyrene', 'Polystyrène (motif)', 'C8H8', { rho: 1050, mu: 50, lam: 0.13, cpL: 183, color: '#7c3aed', ll: 'organique' }),
  heavy('amorceur', 'Peroxyde de benzoyle', 'C14H10O4', { rho: 1330, mu: 1e-3, lam: 0.15, cpL: 300, color: '#be123c', ll: 'organique' }),
  heavy('residu_amorceur', "Fragments d'amorceur", 'C14H10O4', { rho: 1330, mu: 1e-3, lam: 0.15, cpL: 300, color: '#881337', ll: 'organique' }),
  gas('o2', 'Dioxygène', 'O2', 4.31e9, -12500, [28.11, -3.68e-6, 1.746e-5, -1.065e-8], '#dc2626'),
  gas('n2', 'Diazote', 'N2', 9.2e9, -10800, [31.15, -0.01357, 2.68e-5, -1.168e-8], '#64748b'),
  gas('h2', 'Dihydrogène', 'H2', 7.1e9, -4200, [27.14, 9.274e-3, -1.381e-5, 7.645e-9], '#0ea5e9'),
  gas('co2', 'Dioxyde de carbone', 'CO2', 1.65e8, -20000, [19.8, 0.07344, -5.602e-5, 1.715e-8], '#475569'),
  gas('co', 'Monoxyde de carbone', 'CO', 5.66e9, -10800, [30.87, -0.01285, 2.789e-5, -1.272e-8], '#334155'),
  gas('ch4', 'Méthane', 'CH4', 4.0e9, -14000, [19.25, 0.05213, 1.197e-5, -1.132e-8], '#10b981'),
  gas('nh3', 'Ammoniac', 'NH3', 9.3e4, -34000, [27.31, 0.02383, 1.707e-5, -1.185e-8], '#22d3ee'),
  heavy('huile', 'Huile organique', 'C18H38', { rho: 860, mu: 0.02, lam: 0.14, cpL: 565, color: '#ca8a04', ll: 'organique' }),
  heavy('traceur', 'Traceur inerte', 'NaCl', { rho: 1100, mu: 1e-3, lam: 0.6, cpL: 80, color: '#e11d48' }),
  heavy('biomasse', 'Biomasse (C-mol)', 'CH1.8O0.5N0.2', { rho: 1050, mu: 2e-3, lam: 0.5, cpL: 85, color: '#65a30d' }),
  heavy('substrat', 'Substrat (glucose)', 'C6H12O6', { rho: 1540, mu: 2e-3, lam: 0.5, cpL: 360, color: '#eab308' }),
  heavy('soude', 'Soude', 'NaOH', { rho: 2130, mu: 2e-3, lam: 0.6, cpL: 60, color: '#6366f1' }),
  heavy('acide', 'Acide nitrique', 'HNO3', { rho: 1510, mu: 9e-4, lam: 0.5, cpL: 110, color: '#db2777' }),
  heavy('solide', 'Particules solides (silice)', 'SiO2', { rho: 2650, mu: 1e-3, lam: 1.4, cpL: 45, color: '#a16207' }, 'solide'),
];

const byId = new Map(LIBRARY.map((c) => [c.id, c]));
export function compound(id: string): ComponentSpec {
  const c = byId.get(id);
  if (!c) throw new Error(`Composé inconnu : ${id}`);
  return structuredClone(c);
}
export const compounds = (...ids: string[]) => ids.map(compound);

/** Composé personnalisé non volatil par défaut ; tous les champs restent modifiables. */
export function customCompound(id: string, name: string, over: Partial<ComponentSpec> = {}): ComponentSpec {
  const M = over.formula ? molarMass(over.formula) : null;
  return {
    id, name, M: M ?? 0.1, kind: 'lourd', cpLiq: [180, 0, 0, 0], cpGas: [120, 0, 0, 0], Tb: 450, dHvap: 40000,
    rhoLiq: 950, muLiq: 1e-3, lambdaLiq: 0.15, llPhase: 'organique', color: '#0891b2', custom: true, ...over,
  };
}
