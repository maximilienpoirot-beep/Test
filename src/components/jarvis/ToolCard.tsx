/** Carte transparente d'un appel d'outil : ce qui a été demandé au moteur et ce qu'il a répondu. */
import { Check, CircleSlash, LoaderCircle, ShieldQuestion, TriangleAlert } from 'lucide-react';
import { TOOL_INFO, type ToolName } from '../../jarvis/toolSchemas';
import type { CallCard } from '../../jarvis/store';
import { answer } from '../../jarvis/session';

const ICON = { 'en cours': LoaderCircle, ok: Check, erreur: TriangleAlert, confirmation: ShieldQuestion, 'refusé': CircleSlash } as const;
export function ToolCard({ c }: { c: CallCard }) {
  const Icon = ICON[c.state], label = Object.hasOwn(TOOL_INFO, c.name) ? TOOL_INFO[c.name as ToolName].label : c.name, o = c.outcome, rows = o?.status === 'ok' ? (o.rows ?? []) : [], input = JSON.stringify(c.input);
  return (
    <div className={`jcall ${c.state === 'en cours' ? 'run' : c.state === 'refusé' ? 'no' : c.state}`}>
      <div className="jcall-head"><Icon size={14} /><b>{label}</b><span>{c.state !== 'ok' ? c.state : rows.length ? 'calculé par le moteur' : 'fait'}</span></div>
      {o?.status === 'confirmation' && c.state === 'confirmation' && <>
        <p>{o.reason}</p>
        <div className="jask"><button type="button" className="yes" onClick={() => void answer(true, c.id)}>Confirmer</button><button type="button" onClick={() => void answer(false, c.id)}>Annuler</button></div>
      </>}
      {o?.status === 'erreur' && <p>{o.say}</p>}
      {rows.length > 0 && <table><tbody>{rows.map((r, i) => <tr key={i}><th>{r.label}</th>{r.value !== undefined ? <td colSpan={2} className={r.value.length > 28 ? 'long' : ''}>{r.value}</td> : <><td className="was">{r.before}</td><td>{r.after}</td></>}</tr>)}</tbody></table>}
      {input !== '{}' && <details><summary>Appel transmis</summary><code>{c.name} {input}</code></details>}
    </div>
  );
}
