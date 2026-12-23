/** Schémas unifiés du simulateur. Toutes les grandeurs sont en SI (K, Pa, mol, m³, J, kg, s). */
import { z } from 'zod';

const num = z.number().finite();
const poly4 = z.tuple([num, num, num, num]);

export const ComponentSpecSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  formula: z.string().optional(),
  /** Masse molaire, kg/mol */
  M: num.positive(),
  /** condensable : V-L par Antoine ; gaz : permanent (Henry) ; lourd : non volatil ; solide : non volatil, en suspension */
  kind: z.enum(['condensable', 'gaz', 'lourd', 'solide']),
  /** log10(P/Pa) = A - B/(T/K + C) */
  antoine: z.object({ A: num, B: num, C: num, Tmin: num, Tmax: num }).optional(),
  /** Constante de Henry H = P·y/x (Pa) : H(T) = H298·exp(dHsol/R·(1/T - 1/298,15)), dHsol < 0 si dissolution exothermique */
  henry: z.object({ H298: num.positive(), dHsol: num }).optional(),
  /** Cp = a + bT + cT² + dT³, J/mol/K */
  cpLiq: poly4,
  cpGas: poly4,
  /** Température d'ébullition normale (K) et enthalpie de vaporisation à Tb (J/mol) */
  Tb: num.positive(),
  dHvap: num,
  /** Masse volumique liquide (ou solide), kg/m³ */
  rhoLiq: num.positive(),
  /** Viscosité liquide à 298 K, Pa·s */
  muLiq: num.positive(),
  /** Conductivité thermique liquide, W/m/K */
  lambdaLiq: num.positive(),
  /** Phase liquide préférentielle pour la décantation */
  llPhase: z.enum(['aqueuse', 'organique']).default('organique'),
  color: z.string(),
  custom: z.boolean().optional(),
});
export type ComponentSpec = z.infer<typeof ComponentSpecSchema>;

const Arr = z.object({ k0: num.nonnegative(), Ea: num });
export type Arrhenius = z.infer<typeof Arr>;

export const KineticsSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('puissance'),
    k0: num.nonnegative(),
    Ea: num,
    orders: z.record(z.string(), num),
    /** Réversibilité : Keq(Tref) en concentrations (mol/m³)^Σν, dHr de Van 't Hoff = dHr de la réaction */
    reversible: z.object({ Keq: num.positive(), Tref: num.positive() }).optional(),
  }),
  z.object({
    type: z.literal('langmuir'),
    /** mol/kg_cata/s × (m³/mol)^Σordres */
    k0: num.nonnegative(),
    Ea: num,
    orders: z.record(z.string(), num),
    /** Termes d'adsorption K_i = K0·exp(-dHads/RT), m³/mol */
    adsorption: z.array(z.object({ comp: z.string(), K0: num.nonnegative(), dHads: num })),
    exponent: num,
  }),
  z.object({
    type: z.literal('monod'),
    biomass: z.string(),
    substrate: z.string(),
    oxygen: z.string().optional(),
    product: z.string().optional(),
    muMax: num.nonnegative(),
    Ks: num.nonnegative(),
    /** Inhibition par le substrat (Haldane), mol/m³ */
    Ki: num.positive().optional(),
    KO2: num.nonnegative().optional(),
    /** Concentration de produit annulant la croissance (Levenspiel), mol/m³ */
    Pmax: num.positive().optional(),
    /** Optimum thermique (K) et demi-largeur (K) */
    Topt: num.positive(),
    dT: num.positive(),
  }),
  z.object({
    type: z.literal('polymerisation'),
    monomer: z.string(),
    initiator: z.string(),
    polymer: z.string(),
    f: num.min(0).max(1),
    kd: Arr,
    kp: Arr,
    kt: Arr,
    /** Effet de gel (Trommsdorff) : kt = kt·exp(-gel·X) */
    gel: num.nonnegative(),
  }),
]);
export type Kinetics = z.infer<typeof KineticsSchema>;

export const ReactionSpecSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Coefficients algébriques (réactifs < 0). Convention ENSIC : r_i = ν_i·r */
  stoich: z.record(z.string(), num),
  /** Enthalpie de réaction à 298,15 K dans l'état de référence (J/mol d'avancement) */
  dHr: num,
  phase: z.enum(['L', 'G']),
  kinetics: KineticsSchema,
});
export type ReactionSpec = z.infer<typeof ReactionSpecSchema>;

export const ThermoPackageIdSchema = z.enum(['ideal']);
export type ThermoPackageId = z.infer<typeof ThermoPackageIdSchema>;

export const UNIT_TYPES = [
  'feed', 'product', 'mixer', 'splitter', 'pump_compressor', 'valve',
  'cstr', 'cstr_cascade', 'pfr', 'fixed_bed', 'semi_batch', 'fluidized_bed', 'bioreactor',
  'hx_double_pipe', 'hx_shell_tube', 'hx_plate', 'air_cooler', 'reboiler_condenser',
  'flash_vl', 'distillation_trays', 'packed_column', 'decanter_ll', 'hydrocyclone',
  'evaporator_multi_effect', 'filter', 'cip_line',
] as const;
export const UnitTypeSchema = z.enum(UNIT_TYPES);
export type UnitType = z.infer<typeof UnitTypeSchema>;

export const ParamValueSchema = z.union([
  num, z.string(), z.boolean(), z.array(z.string()), z.record(z.string(), num),
]);
export type ParamValue = z.infer<typeof ParamValueSchema>;
export type Params = Record<string, ParamValue>;

export const ProcessNodeSchema = z.object({
  id: z.string().min(1),
  type: UnitTypeSchema,
  name: z.string(),
  position: z.object({ x: num, y: num }),
  params: z.record(z.string(), ParamValueSchema),
});
export type ProcessNode = z.infer<typeof ProcessNodeSchema>;

export const ProcessEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string(),
  sourcePort: z.string(),
  target: z.string(),
  targetPort: z.string(),
});
export type ProcessEdge = z.infer<typeof ProcessEdgeSchema>;

export const FlowsheetSchema = z.object({
  version: z.literal(1),
  name: z.string(),
  description: z.string().default(''),
  thermo: ThermoPackageIdSchema.default('ideal'),
  compounds: z.array(ComponentSpecSchema),
  reactions: z.array(ReactionSpecSchema),
  nodes: z.array(ProcessNodeSchema),
  edges: z.array(ProcessEdgeSchema),
}).superRefine((f, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
  const ids = new Set(f.nodes.map((n) => n.id));
  if (ids.size !== f.nodes.length) fail('Identifiants d\'équipements en double');
  const comps = new Set(f.compounds.map((c) => c.id));
  if (comps.size !== f.compounds.length) fail('Identifiants de composés en double');
  for (const e of f.edges)
    if (!ids.has(e.source) || !ids.has(e.target)) fail(`Liaison ${e.id} : équipement inexistant`);
  for (const r of f.reactions)
    for (const c of Object.keys(r.stoich)) if (!comps.has(c)) fail(`Réaction « ${r.name} » : composé inconnu ${c}`);
});
export type Flowsheet = z.infer<typeof FlowsheetSchema>;

/* ---------- Résultats (jamais importés, donc sans schéma Zod) ---------- */

/** État complet d'un courant. Les tableaux suivent l'ordre de SimulationResult.compIds. */
export interface StreamState {
  T: number;
  P: number;
  /** Débits molaires totaux, liquide, vapeur (mol/s) */
  n: number[];
  nL: number[];
  nV: number[];
  /** Fraction vapeur molaire */
  beta: number;
  /** Débit d'enthalpie (W), référence 298,15 K */
  H: number;
  /** Débit massique (kg/s) */
  m: number;
  /** Débits volumiques liquide et gaz (m³/s) */
  QL: number;
  QV: number;
}

export interface DiagnosticAlert {
  level: 'info' | 'attention' | 'critique';
  code: string;
  message: string;
  nodeId?: string;
}

/** Dimension physique d'une valeur : fixe la conversion dans la couche UI uniquement. */
export type Dim =
  | 'none' | 'fraction' | 'temperature' | 'dT' | 'pression' | 'debitMol' | 'debitMasse' | 'debitVol'
  | 'puissance' | 'volume' | 'longueur' | 'petiteLongueur' | 'surface' | 'temps' | 'UA' | 'U' | 'vitesse'
  | 'micron' | 'duree' | 'jours' | 'parSeconde' | 'parMinute' | 'concentration' | 'masse' | 'masseVol' | 'taux' | 'perteCharge' | 'resGateau' | 'resSupport' | 'viscosite';

export interface Metric { key: string; label: string; value: number; dim: Dim }

export interface Profile {
  key: string;
  title: string;
  xLabel: string;
  xDim: Dim;
  yLabel: string;
  yDim: Dim;
  x: number[];
  series: { name: string; y: number[] }[];
}

/** Grandeurs calculées transmises à la 3D : aucune valeur décorative. */
export interface UnitVisual {
  /** Profil de température interne, de l'entrée vers la sortie (ou du haut vers le bas), K */
  T: number[];
  /** Second fluide (calandre, enveloppe), K, même orientation */
  T2?: number[];
  /** Température du fluide intermédiaire (thermosiphon), K */
  Ti?: number;
  /** Niveau liquide 0..1 */
  level?: number;
  /** Fraction volumique de gaz 0..1 dans le liquide */
  gas?: number;
  /** Taux d'engorgement (1 = engorgement) */
  flood?: number;
  /** Vitesse de rotation, tr/s */
  rpm?: number;
  /** Profil d'activité catalytique ou de dépôt 0..1 */
  profile?: number[];
  /** Fraction séparée (décanteur, cyclone, filtre), 0..1 */
  sep?: number;
  /** Épaisseur relative de gâteau 0..1 */
  cake?: number;
  /** Étape active (CIP) */
  step?: number;
}

export interface UnitResult {
  outlets: Record<string, StreamState>;
  /** Chaleur reçue de l'extérieur (W) */
  Q: number;
  /** Travail reçu (W) */
  W: number;
  /** Chaleur dégagée par les réactions à 298 K (W) */
  Qr: number;
  /** Accumulation instantanée (dynamique seulement) */
  accM?: number;
  accH?: number;
  metrics: Metric[];
  profiles: Profile[];
  alerts: DiagnosticAlert[];
  visual: UnitVisual;
}

export interface NodeResult extends UnitResult {
  /** Écarts relatifs du bilan matière et énergie, recalculés indépendamment du modèle */
  errM: number;
  errH: number;
}

export interface SimulationResult {
  compIds: string[];
  /** Courants par identifiant de liaison */
  streams: Record<string, StreamState>;
  nodes: Record<string, NodeResult>;
  converged: boolean;
  iterations: number;
  residual: number;
  tearEdges: string[];
  cycles: string[][];
  balance: { massIn: number; massOut: number; errM: number; errH: number };
  alerts: DiagnosticAlert[];
  /** Traceur : concentration rapportée à celle de l'injection, par liaison (dynamique) */
  tracer?: Record<string, number>;
  /** Temps simulé (s), dynamique seulement */
  time?: number;
}

export interface RtdResult {
  nodeId: string;
  t: number[];
  E: number[];
  F: number[];
  /** Moments numériques et temps de passage théorique V/Q */
  tMean: number;
  variance: number;
  tau: number;
  /** Aire sous E(t), doit valoir 1 */
  area: number;
}
