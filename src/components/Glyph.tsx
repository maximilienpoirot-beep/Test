import type { ReactNode } from 'react';
import type { UnitType } from '../engine/schema';

/** Symboles de schéma de procédé, 64×64. « fill » porte la température calculée. */
const V = (fill: string, inside: ReactNode = null, x = 20, w = 24) => (
  <><path d={`M${x} 16a${w / 2} 8 0 0 1 ${w} 0v32a${w / 2} 8 0 0 1 ${-w} 0z`} fill={fill} />{inside}</>
);
const lines = (d: string) => <path d={d} fill="none" />;

const DRAW: Record<UnitType, (f: string) => ReactNode> = {
  feed: (f) => <><path d="M10 22h28l14 10-14 10H10z" fill={f} />{lines('M18 32h18')}</>,
  product: (f) => <><path d="M12 22h28l12 10-12 10H12l8-10z" fill={f} /></>,
  mixer: (f) => <><path d="M14 14l36 18-36 18z" fill={f} />{lines('M22 26l10 6-10 6')}</>,
  splitter: (f) => <><path d="M50 14L14 32l36 18z" fill={f} />{lines('M26 32h10l8-6M36 32l8 6')}</>,
  pump_compressor: (f) => <><circle cx="32" cy="30" r="17" fill={f} />{lines('M20 18l28 12-28 12M20 52h24M26 45l-6 7M38 45l6 7')}</>,
  valve: (f) => <><path d="M12 24v20l20-10 20 10V24L32 34z" fill={f} />{lines('M32 34V18M24 18h16')}</>,
  cstr: (f) => V(f, lines('M32 4v36M24 40h16M24 36v8M40 36v8M15 22v24M49 22v24'), 18, 28),
  cstr_cascade: (f) => <><rect x="6" y="14" width="14" height="24" rx="4" fill={f} /><rect x="25" y="20" width="14" height="24" rx="4" fill={f} /><rect x="44" y="26" width="14" height="24" rx="4" fill={f} />{lines('M20 24h5M39 30h5M13 8v22M32 14v22M51 20v22')}</>,
  pfr: (f) => <><rect x="6" y="24" width="52" height="16" rx="8" fill={f} />{lines('M16 32h30M41 27l5 5-5 5')}</>,
  fixed_bed: (f) => V(f, <>{lines('M20 24h24M20 44h24')}<path d="M20 24l24 20M44 24L20 44" fill="none" /></>),
  semi_batch: (f) => V(f, lines('M32 4v36M25 40h14M48 6v8M44 10l4 4 4-4M18 30h28'), 18, 28),
  fluidized_bed: (f) => V(f, <>{lines('M20 48h24')}{[[27, 40], [36, 36], [30, 30], [38, 44], [33, 23]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.4" fill="#fff" />)}</>),
  bioreactor: (f) => V(f, <>{lines('M32 4v30M25 34h14M22 46h20')}{[[26, 40], [32, 42], [38, 40], [36, 24]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.8" fill="#fff" />)}</>, 18, 28),
  hx_double_pipe: (f) => <><rect x="6" y="20" width="52" height="24" rx="4" fill={f} />{lines('M2 32h60M10 27h44M10 37h44')}</>,
  hx_shell_tube: (f) => <><circle cx="32" cy="32" r="20" fill={f} />{lines('M4 32h14l6-10 10 20 8-14 4 4h14')}</>,
  hx_plate: (f) => <><rect x="14" y="10" width="36" height="44" fill={f} />{lines('M23 10v44M32 10v44M41 10v44')}</>,
  air_cooler: (f) => <><rect x="8" y="14" width="48" height="16" fill={f} />{lines('M8 22h6l4-5 5 10 5-10 5 10 5-10 5 10 4-5h9M32 34v8M20 48c6-8 12 4 12-4 0 8 6-4 12 4')}</>,
  reboiler_condenser: (f) => <><circle cx="32" cy="16" r="11" fill={f} /><circle cx="32" cy="46" r="13" fill={f} />{lines('M14 16h10l4-4 6 8 4-4h12M12 46h10l5-6 7 12 5-6h13M32 27v6')}</>,
  flash_vl: (f) => V(f, lines('M20 34h24M20 16l4 3 4-3 4 3 4-3 4 3 4-3')),
  distillation_trays: (f) => <><path d="M22 10a10 6 0 0 1 20 0v44a10 6 0 0 1-20 0z" fill={f} />{lines('M22 18h15M27 25h15M22 32h15M27 39h15M22 46h15')}</>,
  packed_column: (f) => <><path d="M22 10a10 6 0 0 1 20 0v44a10 6 0 0 1-20 0z" fill={f} />{lines('M22 16h20M22 30h20M22 34h20M22 48h20M22 16l20 14M42 16L22 30M22 34l20 14M42 34L22 48')}</>,
  decanter_ll: (f) => <><rect x="6" y="20" width="52" height="26" rx="13" fill={f} />{lines('M8 32h40M48 20v18')}</>,
  hydrocyclone: (f) => <><path d="M18 10h28v14L34 56h-4L18 24z" fill={f} />{lines('M32 4v14M10 14h8M22 24c6 4 14 4 20 0M26 34c4 3 8 3 12 0')}</>,
  evaporator_multi_effect: (f) => <><rect x="5" y="16" width="14" height="34" rx="6" fill={f} /><rect x="25" y="16" width="14" height="34" rx="6" fill={f} /><rect x="45" y="16" width="14" height="34" rx="6" fill={f} />{lines('M12 16V9h10v20h3M32 16V9h10v20h3M52 16V8')}</>,
  filter: (f) => <><rect x="8" y="14" width="48" height="32" fill={f} />{lines('M8 46L56 14M16 14v32M24 14v32M32 14v32M40 14v32M48 14v32M8 52h48')}</>,
  cip_line: (f) => <><rect x="6" y="12" width="13" height="26" rx="4" fill={f} /><rect x="25" y="12" width="13" height="26" rx="4" fill={f} /><rect x="44" y="12" width="13" height="26" rx="4" fill={f} />{lines('M12 38v10h40V38M32 38v10M46 52l6-4-6-4')}</>,
};

export function Glyph({ type, fill = '#e8eef4', size = 48 }: { type: UnitType; fill?: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 64 64" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">{DRAW[type](fill)}</svg>;
}
