import { useEffect, useState } from 'react';
import type { Dim } from '../engine/schema';
import { fmt, fromUi, parseNum, toUi, unitOf } from '../ui/units';

const text = (v: number, dim: Dim) => { const u = toUi(v, dim); return Number.isFinite(u) ? String(Number(u.toPrecision(6))).replace('.', ',') : ''; };

/** Saisie en unité ingénieur, valeur en SI. Validation à la sortie du champ ou avec Entrée. */
export function NumField({ value, dim = 'none', onChange, min, max, label, id, compact }: {
  value: number; dim?: Dim; onChange: (v: number) => void; min?: number; max?: number; label: string; id?: string; compact?: boolean;
}) {
  const [t, setT] = useState(text(value, dim)), [err, setErr] = useState<string | null>(null);
  useEffect(() => { setT(text(value, dim)); setErr(null); }, [value, dim]);
  const commit = () => {
    const u = parseNum(t);
    if (Number.isNaN(u)) { setErr('Nombre attendu'); return; }
    let v = fromUi(u, dim);
    if ((min !== undefined && v < min - 1e-9 * Math.abs(min)) || (max !== undefined && v > max * (1 + 1e-9))) {
      const bad = min !== undefined && v < min ? `Minimum ${fmt(toUi(min, dim))}` : `Maximum ${fmt(toUi(max ?? 0, dim))}`;
      setErr(`${bad} ${unitOf(dim)}`.trim());
      v = min !== undefined && v < min ? min : (max ?? v);
      return;
    }
    setErr(null);
    if (t !== text(value, dim)) onChange(v);
  };
  return (
    <span className={`num ${compact ? 'compact' : ''} ${err ? 'bad' : ''}`}>
      <input id={id} aria-label={label} aria-invalid={!!err} inputMode="decimal" value={t} onChange={(e) => setT(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setT(text(value, dim)); setErr(null); } }} />
      {unitOf(dim) && <span className="unit">{unitOf(dim)}</span>}
      {err && <span className="err" role="alert">{err}</span>}
    </span>
  );
}

export function TextField({ value, onChange, label, className }: { value: string; onChange: (v: string) => void; label: string; className?: string }) {
  const [t, setT] = useState(value);
  useEffect(() => setT(value), [value]);
  const commit = () => { if (t.trim() && t !== value) onChange(t.trim()); else setT(value); };
  return <input className={className ?? 'txt'} aria-label={label} value={t} onChange={(e) => setT(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}
