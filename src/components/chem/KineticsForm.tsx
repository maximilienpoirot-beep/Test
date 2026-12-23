import type { Arrhenius, Dim, Kinetics, ReactionSpec } from '../../engine/schema';
import { useApp } from '../../store';
import { NumField } from '../Fields';

const TYPES: Record<Kinetics['type'], string> = { puissance: 'Loi de puissance (Arrhenius)', langmuir: 'Catalyse hétérogène (Langmuir-Hinshelwood)', monod: 'Bioprocédé (Monod)', polymerisation: 'Polymérisation radicalaire' };

function blank(t: Kinetics['type'], r: ReactionSpec): Kinetics {
  const re = Object.keys(r.stoich).filter((k) => r.stoich[k] < 0), pr = Object.keys(r.stoich).filter((k) => r.stoich[k] > 0), orders = Object.fromEntries(re.map((k) => [k, 1]));
  switch (t) {
    case 'puissance': return { type: t, k0: 1e-3, Ea: 50000, orders };
    case 'langmuir': return { type: t, k0: 1e-3, Ea: 50000, orders, adsorption: re.slice(0, 1).map((comp) => ({ comp, K0: 1e-6, dHads: -30000 })), exponent: 2 };
    case 'monod': return { type: t, biomass: pr[0] ?? '', substrate: re[0] ?? '', oxygen: re.includes('o2') ? 'o2' : undefined, KO2: 0.003, muMax: 1.1e-4, Ks: 0.5, Topt: 310, dT: 12 };
    case 'polymerisation': return { type: t, monomer: re[0] ?? '', polymer: pr[0] ?? '', initiator: 'amorceur', f: 0.6, kd: { k0: 1e15, Ea: 125000 }, kp: { k0: 1e4, Ea: 29000 }, kt: { k0: 6e6, Ea: 7000 }, gel: 0 };
  }
}

export function KineticsForm({ r, onChange }: { r: ReactionSpec; onChange: (k: Kinetics) => void }) {
  const k = r.kinetics, comps = useApp((s) => s.fs.compounds);
  const num = (label: string, value: number, on: (v: number) => void, suffix = '', dim: Dim = 'none', min?: number) => (
    <div className="row" key={label}><label>{label}{suffix && <small> ({suffix})</small>}</label><NumField label={label} value={value} dim={dim} min={min} onChange={on} /></div>
  );
  const pick = (label: string, value: string | undefined, on: (v: string) => void, none = false) => (
    <div className="row" key={label}><label>{label}</label><select aria-label={label} value={value ?? ''} onChange={(e) => on(e.target.value)}>{(none || !value) && <option value="">Aucun</option>}{comps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
  );
  const arr = (label: string, a: Arrhenius, on: (a: Arrhenius) => void) => <div key={label}>{num(`${label}, facteur k₀`, a.k0, (k0) => on({ ...a, k0 }), 'SI', 'none', 0)}{num(`${label}, énergie Ea`, a.Ea / 1000, (v) => on({ ...a, Ea: v * 1000 }), 'kJ/mol')}</div>;
  const orders = (o: Record<string, number>, on: (o: Record<string, number>) => void) => Object.keys(r.stoich).map((id) => num(`Ordre : ${comps.find((c) => c.id === id)?.name ?? id}`, o[id] ?? 0, (v) => on({ ...o, [id]: v })));
  return (
    <div>
      <div className="row"><label htmlFor="kt">Modèle cinétique</label><select id="kt" value={k.type} onChange={(e) => onChange(blank(e.target.value as Kinetics['type'], r))}>{Object.entries(TYPES).map(([t, l]) => <option key={t} value={t}>{l}</option>)}</select></div>
      {k.type === 'puissance' && <>
        {num('Facteur k₀', k.k0, (k0) => onChange({ ...k, k0 }), 'mol, m³, s', 'none', 0)}{num('Énergie d\'activation', k.Ea / 1000, (v) => onChange({ ...k, Ea: v * 1000 }), 'kJ/mol')}
        {orders(k.orders, (o) => onChange({ ...k, orders: o }))}
        <div className="row"><label htmlFor="rv">Réversible (Van 't Hoff)</label><input id="rv" type="checkbox" checked={!!k.reversible} onChange={(e) => onChange({ ...k, reversible: e.target.checked ? { Keq: 1, Tref: 298.15 } : undefined })} /></div>
        {k.reversible && num('Keq à la température de référence', k.reversible.Keq, (Keq) => onChange({ ...k, reversible: { ...k.reversible!, Keq } }), 'concentrations, mol/m³', 'none', 1e-30)}
        {k.reversible && num('Température de référence', k.reversible.Tref, (Tref) => onChange({ ...k, reversible: { ...k.reversible!, Tref } }), '', 'temperature')}
      </>}
      {k.type === 'langmuir' && <>
        {num('Facteur k₀', k.k0, (k0) => onChange({ ...k, k0 }), 'mol/kg cata/s', 'none', 0)}{num('Énergie d\'activation', k.Ea / 1000, (v) => onChange({ ...k, Ea: v * 1000 }), 'kJ/mol')}
        {orders(k.orders, (o) => onChange({ ...k, orders: o }))}{num('Exposant du dénominateur', k.exponent, (exponent) => onChange({ ...k, exponent }))}
        {k.adsorption.map((a, i) => {
          const upd = (p: Partial<typeof a>) => onChange({ ...k, adsorption: k.adsorption.map((q, j) => (j === i ? { ...q, ...p } : q)) });
          return <fieldset key={i}><legend>Adsorption {i + 1}</legend>{pick('Espèce adsorbée', a.comp, (comp) => upd({ comp }))}{num('Facteur K₀', a.K0, (K0) => upd({ K0 }), 'm³/mol', 'none', 0)}{num('Enthalpie d\'adsorption', a.dHads / 1000, (v) => upd({ dHads: v * 1000 }), 'kJ/mol')}
            <button type="button" className="link" onClick={() => onChange({ ...k, adsorption: k.adsorption.filter((_, j) => j !== i) })}>Retirer ce terme</button></fieldset>;
        })}
        <button type="button" className="link" onClick={() => onChange({ ...k, adsorption: [...k.adsorption, { comp: Object.keys(r.stoich)[0] ?? '', K0: 1e-6, dHads: -30000 }] })}>Ajouter un terme d'adsorption</button>
      </>}
      {k.type === 'monod' && <>
        {pick('Biomasse', k.biomass, (biomass) => onChange({ ...k, biomass }))}{pick('Substrat', k.substrate, (substrate) => onChange({ ...k, substrate }))}
        {pick('Oxygène limitant', k.oxygen, (v) => onChange({ ...k, oxygen: v || undefined }), true)}{pick('Produit inhibiteur', k.product, (v) => onChange({ ...k, product: v || undefined, Pmax: v ? (k.Pmax ?? 1000) : undefined }), true)}
        {num('Vitesse µ max', k.muMax, (muMax) => onChange({ ...k, muMax }), '', 'taux', 0)}{num('Constante Ks', k.Ks, (Ks) => onChange({ ...k, Ks }), 'mol/m³', 'none', 0)}
        {num('Inhibition substrat Ki, 0 = aucune', k.Ki ?? 0, (v) => onChange({ ...k, Ki: v > 0 ? v : undefined }), 'mol/m³', 'none', 0)}{k.oxygen && num('Constante K(O₂)', k.KO2 ?? 0, (KO2) => onChange({ ...k, KO2 }), 'mol/m³', 'none', 0)}
        {k.product && num('Produit arrêtant la croissance', k.Pmax ?? 1000, (Pmax) => onChange({ ...k, Pmax }), 'mol/m³', 'none', 1e-6)}{num('Température optimale', k.Topt, (Topt) => onChange({ ...k, Topt }), '', 'temperature')}{num('Demi-largeur thermique', k.dT, (dT) => onChange({ ...k, dT }), '', 'dT', 0.1)}
      </>}
      {k.type === 'polymerisation' && <>
        {pick('Monomère', k.monomer, (monomer) => onChange({ ...k, monomer }))}{pick('Polymère', k.polymer, (polymer) => onChange({ ...k, polymer }))}{pick('Amorceur', k.initiator, (initiator) => onChange({ ...k, initiator }))}
        {num('Efficacité f', k.f, (f) => onChange({ ...k, f }), '', 'fraction', 0)}{arr('Dissociation kd', k.kd, (kd) => onChange({ ...k, kd }))}{arr('Propagation kp', k.kp, (kp) => onChange({ ...k, kp }))}{arr('Terminaison kt', k.kt, (kt) => onChange({ ...k, kt }))}
        {num('Effet de gel', k.gel, (gel) => onChange({ ...k, gel }), '0 = aucun', 'none', 0)}
        <p className="muted small">La décomposition de l'amorceur se déclare comme une réaction distincte (loi de puissance d'ordre 1, même kd).</p>
      </>}
    </div>
  );
}
