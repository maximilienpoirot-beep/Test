import { useMemo } from 'react';
import type { Flowsheet } from '../../engine/schema';
import { outputs, read, usable } from '../../study/outputs';
import { valueOf, type Target } from '../../study/params';
import { useStudy } from '../../store/study';
import { show, unitOf } from '../../ui/units';
import { Chart } from '../Chart';
import { NumField } from '../Fields';
import { curve } from './SweepTab';
import { OutputSelect, RangeFields, TargetPicker } from './Setup';

export function SeekTab({ fs, t }: { fs: Flowsheet; t: Target }) {
  const { base, nodeId, wide, goalOut, goal, search, running, total, setGoal, find, stop, use } = useStudy(), node = fs.nodes.find((n) => n.id === nodeId)!;
  const list = useMemo(() => (base ? outputs(base.fs, base.r) : []), [base]), out = list.find((o) => o.id === goalOut), now = valueOf(node, t);
  const s = search?.s, o = search?.out, near = (x: number) => Math.abs(x - now) <= 1e-6 * Math.max(Math.abs(now), 1e-9);
  return (
    <div className="split">
      <div className="side study-side">
        <h3>Ce que je veux</h3>
        <label className="field">Grandeur<OutputSelect label="Grandeur visée" value={goalOut ?? ''} list={list} onChange={(id) => setGoal({ out: id })} /></label>
        {out && goal !== null && Number.isFinite(goal) && <label className="field">Objectif<NumField label={`Objectif${unitOf(out.dim) && ` en ${unitOf(out.dim)}`}`} value={goal} dim={out.dim} onChange={(v) => setGoal({ value: v })} /></label>}
        {out && base && <p className="muted small">Valeur actuelle : {show(read(base.fs, base.r, out.id), out.dim)}</p>}
        <h3>En jouant sur</h3>
        <TargetPicker fs={fs} t={t} />
        {wide && <RangeFields t={t} r={wide} wide />}
        {running ? <button type="button" className="btn" onClick={stop}>Arrêter</button> : <button type="button" className="btn go wide" disabled={!out || goal === null} onClick={() => void find()}>Chercher</button>}
      </div>
      <div className="detail">
        {running && <p className="muted" role="status">Recherche en cours, {total} calcul{total > 1 ? 's' : ''}…</p>}
        {!running && !s && <p className="muted">Choisissez ce que vous voulez obtenir, puis le réglage à modifier. Exemple : quel volume pour 90 % de conversion ?</p>}
        {s && o && search && <>
          {s.hits.length > 0 && <p className="found">{s.hits.every((h) => h.exact) ? <>{show(search.goal, o.dim, 6)} est atteint {s.hits.length > 1 ? `avec ${s.hits.length} valeurs` : 'avec'} :</> : 'Ce réglage est un nombre entier. Les valeurs qui encadrent l\'objectif :'}</p>}
          <ul className="hits">{s.hits.map((h) => { const bad = h.r.alerts.filter((a) => a.level === 'critique'); return (
            <li key={h.x}><div className="grow"><b>{show(h.x, t.dim, 4)}</b><span>{o.label} : {show(h.y, o.dim, 4)}</span>{bad.map((a) => <span key={`${a.nodeId}${a.code}`} className="note critique">{a.message}</span>)}</div>
              {near(h.x) ? <span className="muted">Déjà en place</span> : <button type="button" className="btn go" onClick={() => use(h.x)}>Appliquer</button>}</li>); })}</ul>
          {!s.hits.length && <p className="note attention">
            {s.jump ? <>Vers {show(s.jump.min, t.dim)}, le procédé change brusquement de régime : il passe d'un côté à l'autre de {show(search.goal, o.dim, 6)} sans s'y arrêter.</>
              : s.span && s.best ? <>{show(search.goal, o.dim, 6)} n'est pas atteint entre {show(wide!.min, t.dim)} et {show(wide!.max, t.dim)}. La grandeur y va de {show(s.span.min, o.dim)} à {show(s.span.max, o.dim)}. Au plus près : {show(s.best.y, o.dim)} pour {show(s.best.x, t.dim)}. Élargissez la plage, ou jouez sur un autre réglage.</>
                : 'Aucun calcul n\'a abouti dans cette plage. Rapprochez-la de la valeur actuelle.'}</p>}
          {s.points.length > 1 && s.span && s.span.max > s.span.min && <Chart p={curve(fs, s.points.filter((p) => usable(p.r)), o, t, node.name)} goal={{ y: search.goal, label: 'objectif' }} mark={now >= s.points[0].x && now <= s.points[s.points.length - 1].x ? { x: now, label: 'actuel' } : undefined} />}
          <p className="muted small">Trouvé avec {s.points.length} calculs complets du procédé, en régime permanent.</p>
        </>}
      </div>
    </div>
  );
}
