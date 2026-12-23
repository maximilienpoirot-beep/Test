/** Contrôle anti-invention : tout nombre d'une réponse doit figurer dans un résultat d'outil ou dans la demande. */
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const clean = (t: string) => t.replace(/\s?[·×x]\s?10([⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, e: string) => `e${e.replace(/./g, (c) => (c === '⁻' ? '-' : c === '⁺' ? '' : String(SUP.indexOf(c))))}`)
  .replace(/[²³]/g, '').replace(/(\d)[\s\u202f\u00a0](?=\d{3}(?!\d))/g, '$1').replace(/[−–](?=\d)/g, '-').replace(/(\d),(\d)/g, '$1.$2');
interface Num { raw: string; v: number; dec: number; exp: number }
function numbers(t: string): Num[] {
  // Un chiffre collé à une lettre ou à un tiret appartient à un repère (R-101, C601, CO2)
  return [...clean(t).matchAll(/(?<![\p{L}\d.]|\p{L}-)(\d+(?:\.(\d+))?)(?:e(-?\d+))?(?![\d]|\p{L}\d)/gu)].map((m) => ({ raw: m[0], v: Number(m[0]), dec: m[2]?.length ?? 0, exp: Number(m[3] ?? 0) }));
}
/** Nombres sans source. Un arrondi est admis ; les petits entiers sans décimale (« deux alertes », « 3 effets ») sont ignorés. */
export function unverified(text: string, sources: string[]): string[] {
  const known = sources.flatMap(numbers).map((n) => n.v);
  return [...new Set(numbers(text).filter((n) => !(n.dec === 0 && n.exp === 0 && n.v <= 10 && !new RegExp(`(?<!\\d)${n.raw}\\s?[%°]`).test(clean(text))) && !known.some((k) => Math.abs(k - n.v) <= 0.5 * 10 ** (n.exp - n.dec) * (1 + 1e-9))).map((n) => n.raw.replace('.', ',')))];
}
