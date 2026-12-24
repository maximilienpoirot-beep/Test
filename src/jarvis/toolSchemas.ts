/**
 * Contrats Zod des outils du copilote. Fichier partagé par le navigateur et le proxy : il n'importe que Zod.
 * Une valeur numérique est toujours accompagnée de son unité ; sans unité, c'est celle affichée par l'interface.
 */
import { z } from 'zod';

const unitId = z.string().min(1).describe("Identifiant de l'équipement (ex. « R1 »), pris dans la liste fournie");
const patch = {
  unitId,
  paramKey: z.string().min(1).describe('Clé du paramètre renvoyée par inspect_unit. Alimentation : « flows » = débit molaire total à composition constante, « flows.<composé> » = débit d\'un composé'),
  value: z.union([z.number(), z.string(), z.boolean()]).describe('Nouvelle valeur : nombre exprimé dans `unit`, ou valeur d\'une option'),
  unit: z.string().optional().describe('Unité de `value` : °C, K, bar, Pa, %, kmol/h, mol/s, kW/K, m³, L, mm… ou « SI ». Absente : unité affichée par l\'interface (°C, bar, %, kmol/h, kW/K, mm…)'),
};
const patchSchema = z.strictObject(patch);

const range = {
  min: z.number().optional().describe('Début de la plage explorée, dans `rangeUnit`. Absent : plage choisie autour de la valeur actuelle'),
  max: z.number().optional().describe('Fin de la plage explorée'),
  rangeUnit: z.string().optional().describe('Unité de `min` et `max` ; absente : unité affichée par l\'interface'),
};
const output = z.string().min(1).describe('Nom d\'un résultat tel que renvoyé par inspect_unit (ex. « Conversion », « Pureté du distillat »), ou « Température », « Teneur en <composé> » d\'une sortie');

export const SCHEMAS = {
  get_simulation_report: z.strictObject({}),
  inspect_unit: z.strictObject({ unitId }),
  inspect_stream: z.strictObject({ streamId: z.string().min(1).describe('Identifiant de la liaison') }),
  update_unit_param: patchSchema,
  set_simulation_mode: z.strictObject({
    mode: z.enum(['steady', 'dynamic']).optional().describe('steady : régime permanent ; dynamic : simulation dans le temps'),
    running: z.boolean().optional().describe('true : lecture ; false : pause'),
    speed: z.number().positive().optional().describe('Secondes simulées par seconde réelle, ramenées à la vitesse disponible la plus proche'),
    reset: z.boolean().optional().describe('Revenir à t = 0'),
  }),
  run_rtd_pulse: z.strictObject({ unitId: unitId.optional(), tracerAmount: z.number().positive().optional().describe('Quantité de traceur en mol (défaut : 10 ppm du volume)') }),
  compare_scenarios: z.strictObject({ label: z.string().min(1).describe('Nom court de la variante'), patches: z.array(patchSchema).min(1).describe('Modifications appliquées ensemble à une copie du procédé') }),
  find_value_for_target: z.strictObject({
    unitId, paramKey: patch.paramKey, output, outputUnitId: unitId.optional().describe('Équipement dont on vise le résultat, s\'il est différent ou ambigu'),
    target: z.number().describe('Valeur visée, exprimée dans `unit`'), unit: z.string().optional().describe('Unité de `target`'), ...range,
  }),
  sweep_unit_param: z.strictObject({ unitId, paramKey: patch.paramKey, outputs: z.array(output).optional().describe('Résultats suivis, quatre au plus ; absent : ceux de l\'équipement'), ...range, showCurve: z.boolean().optional().describe('true : ouvre la fenêtre des courbes, si l\'utilisateur veut les voir') }),
  focus_camera_on_unit: z.strictObject({ unitId: z.string().nullable().describe("Équipement à cadrer ; null pour la vue d'ensemble") }),
  set_view_mode: z.strictObject({ mode: z.enum(['split', 'pfd', '3d']) }),
  toggle_hologram_mode: z.strictObject({ enabled: z.boolean().optional().describe('Absent : bascule') }),
  switch_preset: z.strictObject({ presetId: z.string().min(1) }),
  undo_last_jarvis_action: z.strictObject({}),
} as const;
export type ToolName = keyof typeof SCHEMAS;
export type ToolInput<K extends ToolName> = z.infer<(typeof SCHEMAS)[K]>;
export type Patch = z.infer<typeof patchSchema>;
export const TOOL_NAMES = Object.keys(SCHEMAS) as ToolName[];

/** Nom affiché dans la carte, description pour le modèle */
export const TOOL_INFO: Record<ToolName, { label: string; description: string }> = {
  get_simulation_report: { label: 'Rapport de simulation', description: 'Indicateurs calculés, écarts de bilan matière et énergie, convergence, alertes et équipements les plus contraints. À appeler avant toute affirmation chiffrée sur le procédé.' },
  inspect_unit: { label: 'Inspection d\'un équipement', description: 'Paramètres (clé, valeur, bornes, unité), courants d\'entrée et de sortie, résultats, profils internes et hypothèses du modèle.' },
  inspect_stream: { label: 'Inspection d\'un courant', description: 'Température, pression, débits, fraction vapeur et composition molaire d\'une liaison.' },
  update_unit_param: { label: 'Modification d\'un paramètre', description: 'Modifie un paramètre, relance le calcul et renvoie les valeurs avant et après, les effets et les nouvelles alertes. Annulable. Renvoie requiresConfirmation si le changement est important : l\'utilisateur doit alors valider lui-même, ne pas rappeler l\'outil.' },
  set_simulation_mode: { label: 'Mode de simulation', description: 'Régime permanent ou dynamique, lecture, pause, retour à t = 0, vitesse.' },
  run_rtd_pulse: { label: 'Injection de traceur', description: 'Injecte un traceur dans la simulation dynamique, ouvre la distribution des temps de séjour et renvoie ses moments.' },
  compare_scenarios: { label: 'Comparaison de scénarios', description: 'Calcule une variante sur une copie du procédé, sans rien modifier à l\'écran, et la compare à l\'état actuel. Un appel par variante.' },
  find_value_for_target: { label: 'Recherche d\'un objectif', description: 'Cherche la valeur d\'un réglage qui donne un résultat voulu (« quel volume pour 90 % de conversion ? »), en régime permanent, sur une copie. Renvoie toutes les solutions trouvées, ou la meilleure valeur atteinte. Ne modifie rien.' },
  sweep_unit_param: { label: 'Balayage d\'un réglage', description: 'Calcule l\'effet d\'un réglage sur toute une plage, en régime permanent, sur des copies, et prépare les courbes dans la fenêtre « Étudier ». Ne modifie rien.' },
  focus_camera_on_unit: { label: 'Cadrage 3D', description: 'Sélectionne un équipement et y amène la caméra.' },
  set_view_mode: { label: 'Changement de vue', description: 'split : schéma et 3D ; pfd : schéma ; 3d : usine.' },
  toggle_hologram_mode: { label: 'Mode hologramme', description: 'Active ou quitte le mode hologramme.' },
  switch_preset: { label: 'Chargement d\'un scénario', description: 'Remplace le procédé affiché par un scénario fourni. Demande toujours une confirmation à l\'utilisateur.' },
  undo_last_jarvis_action: { label: 'Annulation', description: 'Annule la dernière action du copilote, sans toucher aux modifications faites à la main.' },
};
