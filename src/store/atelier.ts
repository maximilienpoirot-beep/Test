/** État de l'atelier de création : étape du guide, liaison en cours, recadrage demandé. */
import { create } from 'zustand';
import type { Step } from '../atelier/advice';
import { addAfter, insertOn, join, nextInlet, nodeOf, ports } from '../atelier/build';
import type { Flowsheet, UnitType } from '../engine/schema';
import { useApp } from './index';

interface AtelierState {
  /** Étape choisie, valable pour le procédé `loadId` ; sinon le guide choisit */
  step: { n: Step; loadId: number } | null;
  /** Sortie à relier ; `target` : équipement visé quand il reste à choisir son entrée */
  linking: { id: string; port: string; target?: string } | null;
  /** Change à chaque ajout : le schéma se recadre */
  fit: number;
  setStep: (n: Step) => void;
  setLinking: (l: AtelierState['linking']) => void;
  apply: (f: (d: Flowsheet) => void) => void;
  after: (id: string, type: UnitType, port: string) => void;
  insert: (edge: string, type: UnitType) => void;
  /** Équipement touché pendant une liaison */
  aim: (id: string) => void;
  finish: (target: string, port: string) => void;
}
const app = () => useApp.getState();
export const useAtelier = create<AtelierState>()((set, get) => {
  const place = (f: (d: Flowsheet) => string | null) => { let id: string | null = null; get().apply((d) => { id = f(d); }); if (id) app().select({ kind: 'node', id }); };
  return {
    step: null, linking: null, fit: 0,
    setStep: (n) => { set({ step: { n, loadId: app().loadId } }); app().select(null); },
    setLinking: (linking) => set({ linking }),
    apply: (f) => { app().edit(f); set((s) => ({ fit: s.fit + 1 })); },
    after: (id, type, port) => place((d) => addAfter(d, id, type, port)),
    insert: (edge, type) => place((d) => insertOn(d, edge, type)),
    aim: (id) => {
      const l = get().linking, n = nodeOf(app().fs, id);
      if (!l || !n) return;
      if (id === l.id) { set({ linking: null }); return; }
      const ins = ports(n, 'in'), free = nextInlet(app().fs, n);
      if (!ins.length) { app().setNotice({ text: `${n.name} n'a pas d'entrée. Touchez un autre équipement.` }); return; }
      // Les entrées d'un mélangeur sont équivalentes : la première libre convient
      if (ins.length === 1) get().finish(id, ins[0].id); else if (n.type === 'mixer' && free) get().finish(id, free.id); else set({ linking: { ...l, target: id } });
    },
    finish: (target, port) => {
      const l = get().linking;
      if (!l) return;
      let mixer: string | null = null;
      get().apply((d) => { mixer = join(d, l.id, l.port, target, port).mixer; });
      set({ linking: null });
      if (mixer && mixer !== target) app().setNotice({ text: 'Cette entrée était déjà alimentée : un mélangeur réunit les deux courants.' });
      app().select({ kind: 'node', id: target });
    },
  };
});
