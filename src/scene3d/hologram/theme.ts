/** Palette du mode hologramme. La couleur d'un équipement ne dépend que des alertes du solveur. */
import type { Level } from '../../ui/status';

export const HOLO = { bg: '#040b16', fog: '#071426', cyan: '#00e5ff', amber: '#ff9100', red: '#ff2d55', ink: '#d8f6ff' } as const;
export const COLOR: Record<Level, string> = { nominal: HOLO.cyan, attention: HOLO.amber, critique: HOLO.red };
