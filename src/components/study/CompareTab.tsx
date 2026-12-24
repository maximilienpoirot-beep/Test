import { useEffect, useMemo, useState } from 'react';
import type { Flowsheet, SimulationResult } from '../../engine/schema';
import { PRESETS } from '../../engine/presets';
import { usable } from '../../study/outputs';
import { compare, type Line } from '../../study/compare';
import { useApp } from '../../store';
import { engine } from '../../store/engine';
import { useProjects } from '../../store/projects';
import { useStudy } from '../../store/study';

function Table({ lines, a, b }: { lines: Line[]; a: string; b: string }) {
  return <div className="scroll-x"><table className="streams versus"><thead><tr><th /><th>{a}</th><th>{b}</th><th>Écart</th></tr></thead><tbody>{lines.map((l, i) => <Rows key={`${l.unit}${l.label}`} l={l} first={lines[i - 1]?.unit !== l.unit} />)}</tbody></table></div>;
}
const Rows = ({ l, first }: { l: Line; first: boolean }) => <>{first && <tr className="sub"><th colSpan={4}>{l.unit}</th></tr>}<tr className={l.changed ? 'diff' : ''}><th>{l.label}</th><td>{l.a}</td><td>{l.b}</td><td>{l.delta}</td></tr></>;

export function CompareTab({ fs }: { fs: Flowsheet }) {
  const { versions, keep, restore } = useStudy(), presetId = useApp((s) => s.presetId), projectId = useApp((s) => s.projectId), projects = useProjects((s) => s.list), read = useProjects((s) => s.read);
  // D'office, seulement une version de ce procédé-ci : ailleurs, les mêmes repères désignent d'autres équipements
  const last = versions.filter((x) => x.projectId === projectId && x.presetId === presetId).at(-1), origin = PRESETS.find((p) => p.id === presetId), [left, setLeft] = useState(''), [all, setAll] = useState(false), [res, setRes] = useState<{ a: Flowsheet; b: Flowsheet; ra: SimulationResult; rb: SimulationResult } | null>(null), [error, setError] = useState<string | null>(null);
  const others = projects.filter((p) => p.id !== projectId), fallback = last ? `v:${last.id}` : origin ? 'o' : others[0] ? `p:${others[0].id}` : '', chosen = left || fallback;
  const v = versions.find((x) => `v:${x.id}` === chosen);
  const ref = useMemo((): Flowsheet | null => (chosen === 'o' ? (origin?.flowsheet ?? null) : chosen.startsWith('v:') ? (versions.find((x) => `v:${x.id}` === chosen)?.fs ?? null) : chosen ? read(chosen.slice(2)) : null), [chosen, origin, versions, read]);
  useEffect(() => {
    let live = true;
    setRes(null); setError(null);
    if (ref) void Promise.all([engine.solveScenario(ref), engine.solveScenario(fs)]).then(([ra, rb]) => { if (live) setRes({ a: ref, b: fs, ra, rb }); }, (e: unknown) => { if (live) setError(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [ref, fs]);
  const c = useMemo(() => res && compare(res.a, res.ra, res.b, res.rb), [res]), lines = c ? (all ? c.results : c.results.filter((l) => l.changed)) : [], failed = res ? [!usable(res.ra) && 'A', !usable(res.rb) && 'B'].filter(Boolean) : [];
  return (
    <div className="split">
      <div className="side study-side">
        <label className="field">Version A, la référence<select value={chosen} onChange={(e) => setLeft(e.target.value)}>
          {!chosen && <option value="">Aucune pour l'instant</option>}
          {versions.length > 0 && <optgroup label="Versions retenues">{[...versions].reverse().map((x) => <option key={x.id} value={`v:${x.id}`}>{x.name}</option>)}</optgroup>}
          {origin && <optgroup label="Parcours guidé"><option value="o">{origin.title}, d'origine</option></optgroup>}
          {others.length > 0 && <optgroup label="Mes projets">{others.map((p) => <option key={p.id} value={`p:${p.id}`}>{p.name}</option>)}</optgroup>}
        </select></label>
        <p className="field">Version B<b>{fs.name}, tel qu'affiché</b></p>
        <button type="button" className="btn" onClick={() => { keep(); setLeft(''); }}>Retenir la version affichée</button>
        <p className="muted small">Retenez une version, modifiez le procédé, puis revenez ici pour voir ce qui a changé. Les versions retenues s'effacent quand la page se ferme. Pour en garder une, dupliquez-la dans « Mes projets ».</p>
        {v && v.projectId === projectId && v.presetId === presetId && c && (c.settings.length > 0 || c.structure.length > 0) && <button type="button" className="btn" onClick={() => restore(v)}>Revenir à la version A</button>}
      </div>
      <div className="detail">
        {error && <p className="note critique">{error}</p>}
        {!ref && <p className="muted">Il faut une première version à laquelle comparer. Touchez « Retenir la version affichée », puis modifiez le procédé.</p>}
        {ref && !c && !error && <p className="muted" role="status">Calcul des deux versions…</p>}
        {c && <>
          {failed.length > 0 && <p className="note attention">Le calcul de la version {failed.join(' et de la version ')} n'a pas abouti : ses résultats ne sont pas comparés.</p>}
          {!c.shared ? <p className="muted">Ces deux procédés n'ont aucun équipement en commun. La comparaison sert à deux versions d'un même procédé.</p> : <>
            <h3>Ce qui a été changé</h3>
            {c.structure.map((s) => <p key={s} className="note">{s}</p>)}
            {c.settings.length ? <Table lines={c.settings} a="A" b="B" /> : !c.structure.length && <p className="muted">Rien : les deux versions sont identiques.</p>}
            {!failed.length && <>
              <h3>Effet sur les résultats</h3>
              {lines.length ? <Table lines={lines} a="A" b="B" /> : <p className="muted">Aucun résultat ne change.</p>}
              <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Montrer aussi ce qui ne change pas</label>
            </>}
          </>}
        </>}
      </div>
    </div>
  );
}
