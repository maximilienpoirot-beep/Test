import { useApp } from '../store';
import { show } from '../ui/units';

/** Courants du procédé, un par ligne */
export function StreamList() {
  const fs = useApp((s) => s.fs), result = useApp((s) => s.result), select = useApp((s) => s.select), name = (id: string) => fs.nodes.find((n) => n.id === id)?.name ?? id;
  return (
    <table className="streams list"><thead><tr><th>De, vers</th><th>T</th><th>P</th><th>Débit</th></tr></thead><tbody>
      {fs.edges.map((e) => { const s = result?.streams[e.id]; return s && <tr key={e.id}><th><button type="button" className="link" onClick={() => select({ kind: 'edge', id: e.id })}>{name(e.source)} → {name(e.target)}</button></th><td>{show(s.T, 'temperature')}</td><td>{show(s.P, 'pression')}</td><td>{show(s.m, 'debitMasse')}</td></tr>; })}
    </tbody></table>
  );
}
