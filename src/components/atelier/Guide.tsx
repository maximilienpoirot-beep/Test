import { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Plus, Search, X } from 'lucide-react';
import { advise, steps, type Advice, type Step } from '../../atelier/advice';
import { addReaction, arrange } from '../../atelier/build';
import { TEMPLATES } from '../../atelier/templates';
import { LIBRARY } from '../../engine/compounds';
import { RX_LIB } from '../../engine/reactions';
import type { ComponentSpec } from '../../engine/schema';
import { recP } from '../../engine/units/base';
import { unitModel } from '../../engine/units';
import { useApp } from '../../store';
import { useAtelier } from '../../store/atelier';
import { useProjects } from '../../store/projects';
import { show } from '../../ui/units';
import { equation } from '../chem/ReactionEditor';
import { TextField } from '../Fields';
import { Glyph } from '../Glyph';
import { RtdCompare } from '../Rtd';
import { StreamList } from '../StreamList';
import './atelier.css';

const NAMES: Record<Step, string> = { 1: 'Composés', 2: 'Réactions', 3: 'Équipements', 4: 'Réglages' };
const ALL: Step[] = [1, 2, 3, 4];
const KIND: Record<ComponentSpec['kind'], string> = { condensable: 'liquide volatil', gaz: 'gaz', lourd: 'liquide non volatil', solide: 'solide' };
const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function Todo({ list }: { list: Advice[] }) {
  const { apply, setStep } = useAtelier.getState(), select = useApp((s) => s.select);
  if (!list.length) return null;
  return (
    <section className="todo" aria-label="À faire">
      <h3>À faire{list.length > 3 ? ` (${list.length})` : ''}</h3>
      <ul>{list.slice(0, 3).map((a) => (
        <li key={a.key}><p>{a.text}</p>
          {a.fix ? <button type="button" className="btn" onClick={() => apply(a.fix!.apply)}>{a.fix.label}</button>
            : a.nodeId ? <button type="button" className="btn" onClick={() => select({ kind: 'node', id: a.nodeId! })}>Voir</button>
              : <button type="button" className="btn" onClick={() => setStep(a.step)}>{NAMES[a.step]}</button>}
        </li>
      ))}</ul>
    </section>
  );
}

function Compounds() {
  const fs = useApp((s) => s.fs), { setChemistry, setEditor, setNotice } = useApp.getState(), [q, setQ] = useState('');
  const avail = LIBRARY.filter((l) => !fs.compounds.some((c) => c.id === l.id) && (!q || plain(`${l.name} ${l.formula ?? ''}`).includes(plain(q))));
  const remove = (c: ComponentSpec) => {
    const rx = fs.reactions.find((r) => c.id in r.stoich), f = fs.nodes.find((n) => n.type === 'feed' && (recP(n.params, 'flows')[c.id] ?? 0) > 0);
    if (rx || f) setNotice({ text: `${c.name} sert dans « ${rx?.name ?? f?.name} ». Retirez-le d'abord de là.` });
    else setChemistry(fs.compounds.filter((x) => x.id !== c.id), fs.reactions);
  };
  return <>
    <p className="muted">Tout ce qui entre dans le procédé ou s'y forme.</p>
    {fs.compounds.length > 0 && <ul className="have">{fs.compounds.map((c) => <li key={c.id}><span className="dot" style={{ background: c.color }} />{c.name}<button type="button" aria-label={`Retirer ${c.name}`} onClick={() => remove(c)}><X size={15} /></button></li>)}</ul>}
    <label className="find"><Search size={16} /><input className="txt" aria-label="Chercher un composé" placeholder="Chercher : eau, H2, éthanol…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
    <ul className="pick">{avail.map((l) => <li key={l.id}><button type="button" onClick={() => { setChemistry([...fs.compounds, structuredClone(l)], fs.reactions); setQ(''); }}><Plus size={16} /><span>{l.name}<small>{l.formula} · {KIND[l.kind]}</small></span></button></li>)}</ul>
    {!avail.length && <p className="muted">Aucun composé de ce nom dans la bibliothèque.</p>}
    <button type="button" className="btn" onClick={() => setEditor(true, 'c')}>Créer ou modifier un composé</button>
  </>;
}

function Reactions() {
  const fs = useApp((s) => s.fs), { setChemistry, setEditor, edit } = useApp.getState(), label = (id: string) => (fs.compounds.find((c) => c.id === id) ?? LIBRARY.find((c) => c.id === id))?.formula ?? id;
  const missing = (id: string) => Object.keys(RX_LIB[id].stoich).filter((c) => !fs.compounds.some((x) => x.id === c)).length;
  const avail = Object.values(RX_LIB).filter((r) => !fs.reactions.some((x) => x.id === r.id)).sort((a, b) => missing(a.id) - missing(b.id));
  return <>
    <p className="muted">Pas de transformation chimique ? Passez directement aux équipements.</p>
    {fs.reactions.length > 0 && <ul className="have col">{fs.reactions.map((r) => <li key={r.id}><span className="grow">{r.name}<small>{equation(r, label)}</small></span><button type="button" aria-label={`Retirer ${r.name}`} onClick={() => setChemistry(fs.compounds, fs.reactions.filter((x) => x.id !== r.id))}><X size={15} /></button></li>)}</ul>}
    <button type="button" className="btn" onClick={() => setEditor(true, 'r')}>{fs.reactions.length ? 'Modifier ou écrire une réaction' : 'Écrire ma réaction'}</button>
    <h3>Réactions types</h3>
    <ul className="pick">{avail.map((r) => { const m = missing(r.id); return <li key={r.id}><button type="button" onClick={() => edit((d) => { addReaction(d, r.id); if (r.kinetics.type === 'polymerisation') addReaction(d, 'decomposition_amorceur'); })}><Plus size={16} /><span>{r.name}<small>{equation(r, label)}{m > 0 && ` · ajoute ${m} composé${m > 1 ? 's' : ''}`}</small></span></button></li>; })}</ul>
  </>;
}

function Units() {
  const fs = useApp((s) => s.fs), select = useApp((s) => s.select), result = useApp((s) => s.result), { apply, setStep } = useAtelier.getState(), [other, setOther] = useState(false), empty = !fs.nodes.length;
  return <>
    {(empty || other) && <>
      <p className="muted">{empty ? 'Partez d\'un modèle déjà relié, ou touchez un équipement dans la liste de gauche.' : 'Le modèle choisi remplacera le schéma actuel. « Annuler » permet de revenir en arrière.'}</p>
      <ul className="models">{TEMPLATES.map((t) => { const no = t.blocked(fs); return (
        <li key={t.id}><button type="button" disabled={!!no} onClick={() => { apply((d) => { d.nodes = []; d.edges = []; t.build(d); }); setOther(false); setStep(4); }}>
          <span className="chain">{t.chain.map((u, i) => <Glyph key={i} type={u} size={30} />)}</span><b>{t.title}</b><small>{no ?? t.text}</small></button></li>); })}</ul>
    </>}
    {!empty && !other && <>
      <p className="muted">Touchez un équipement du schéma pour en ajouter un après lui ou le relier. Touchez une liaison pour y insérer un équipement.</p>
      <ul className="pick">{fs.nodes.map((n) => <li key={n.id}><button type="button" onClick={() => select({ kind: 'node', id: n.id })}><Glyph type={n.type} size={28} /><span>{n.name}<small>{unitModel(n.type).label}{result?.nodes[n.id]?.alerts.some((a) => a.level === 'critique') ? ' · alerte critique' : ''}</small></span></button></li>)}</ul>
      <div className="two"><button type="button" className="btn" onClick={() => apply(arrange)}>Ranger le schéma</button><button type="button" className="btn" onClick={() => setOther(true)}>Changer de modèle</button></div>
    </>}
  </>;
}

function Settings() {
  const fs = useApp((s) => s.fs), result = useApp((s) => s.result), select = useApp((s) => s.select), list = fs.nodes.filter((n) => unitModel(n.type).params.length > 0);
  if (!fs.nodes.length) return <p className="muted">Ajoutez d'abord des équipements (étape 3).</p>;
  return <>
    <p className="muted">Les valeurs proposées sont un point de départ, pas un dimensionnement. Touchez un équipement pour les ajuster.</p>
    <ul className="pick">{list.map((n) => { const m = result?.nodes[n.id]?.metrics[0], s = n.type === 'feed' ? result?.nodes[n.id]?.outlets.out : undefined; return (
      <li key={n.id}><button type="button" onClick={() => select({ kind: 'node', id: n.id })}><Glyph type={n.type} size={28} /><span>{n.name}<small>{s ? `${show(s.m, 'debitMasse')} à ${show(s.T, 'temperature')}` : m ? `${m.label} : ${show(m.value, m.dim)}` : unitModel(n.type).label}</small></span><ChevronRight size={16} /></button></li>); })}</ul>
    <RtdCompare />
    {fs.edges.length > 0 && <><h3>Courants</h3><StreamList /></>}
  </>;
}

/** Guide de création, affiché dans l'inspecteur quand rien n'est sélectionné sur un procédé personnel */
export function Guide() {
  const fs = useApp((s) => s.fs), result = useApp((s) => s.result), busy = useApp((s) => s.busy), loadId = useApp((s) => s.loadId), project = useApp((s) => s.projectId), edit = useApp((s) => s.edit), chosen = useAtelier((s) => s.step), { setStep } = useAtelier.getState(), place = useProjects((s) => s.place);
  const list = advise(fs, busy ? null : result), state = steps(fs, list), auto: Step = !fs.compounds.length ? 1 : !fs.nodes.length ? 3 : 4, kept = chosen?.loadId === loadId, step = kept ? chosen.n : auto;
  // L'étape de départ est retenue : elle ne change ensuite que si on le demande
  useEffect(() => { if (!kept) useAtelier.setState({ step: { n: auto, loadId } }); }, [kept, auto, loadId]);
  return (
    <>
      <div className="insp-head"><div className="grow"><TextField className="title" label="Nom du procédé" value={fs.name} onChange={(v) => edit((d) => { d.name = v; })} />
        {project ? <p className="muted">{place === 'compte' ? 'Enregistré sur votre compte Claude' : place === 'echec' ? 'Enregistré ici seulement : le compte n\'a pas répondu' : 'Enregistré dans ce navigateur'}</p>
          : <button type="button" className="link" onClick={() => useProjects.getState().keepCurrent()}>Enregistrer dans mes projets</button>}</div></div>
      <div className="steps" role="tablist" aria-label="Étapes de création">{ALL.map((n) => <button key={n} type="button" role="tab" aria-selected={step === n} className={state[n]} onClick={() => setStep(n)}><i>{state[n] === 'fait' ? <Check size={14} /> : state[n] === 'alerte' ? '!' : n}</i>{NAMES[n]}</button>)}</div>
      <div className="insp-body guide">
        <Todo list={list.filter((a) => a.key !== 'vide' && a.key !== 'composes')} />
        {step === 1 ? <Compounds /> : step === 2 ? <Reactions /> : step === 3 ? <Units /> : <Settings />}
      </div>
      <footer className="guide-foot">
        <button type="button" className="btn" disabled={step === 1} onClick={() => setStep((step - 1) as Step)}><ChevronLeft size={16} />Précédent</button>
        {step < 4 && <button type="button" className="btn go" disabled={step === 1 && !fs.compounds.length} onClick={() => setStep((step + 1) as Step)}>{NAMES[(step + 1) as Step]}<ChevronRight size={16} /></button>}
      </footer>
    </>
  );
}
