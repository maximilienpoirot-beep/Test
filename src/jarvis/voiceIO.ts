/** Entrée et sortie vocales derrière deux interfaces : un autre moteur peut les remplacer sans toucher au reste. */
import { isWebKit, refusal } from './host';

export interface SpeechHandlers { onText: (text: string, final: boolean) => void; onEnd: () => void; onError: (message: string, fatal: boolean) => void }
export interface SpeechInput { readonly supported: boolean; start: (h: SpeechHandlers) => void; /** Fin d'écoute, le texte entendu est rendu */ stop: () => void; /** Fin d'écoute, rien n'est rendu */ abort: () => void }
export interface TtsProvider { readonly supported: boolean; speak: (text: string) => void; cancel: () => void }

/* L'API n'est pas décrite dans les types du DOM : on ne déclare que ce qui sert */
interface RecEvent { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }
interface Recognition { lang: string; continuous: boolean; interimResults: boolean; start: () => void; stop: () => void; abort: () => void; onresult: ((e: RecEvent) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null }
type RecognitionClass = new () => Recognition;
const findRecognition = (): RecognitionClass | undefined => { const g = globalThis as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass }; return g.SpeechRecognition ?? g.webkitSpeechRecognition; };
const ERRORS: Record<string, [string, boolean]> = {
  'not-allowed': ['Micro refusé par le navigateur. Autorisez-le, ou tapez votre commande.', true], 'service-not-allowed': ['La reconnaissance vocale est bloquée ici. Tapez votre commande.', true], 'audio-capture': ['Aucun micro détecté. Tapez votre commande.', true],
  network: ['La reconnaissance vocale du navigateur a besoin du réseau. Tapez votre commande.', false], 'no-speech': ['Je n\'ai rien entendu.', false], 'language-not-supported': ['Le français n\'est pas disponible pour la reconnaissance vocale de ce navigateur.', true],
};
export class WebSpeechInput implements SpeechInput {
  private rec: Recognition | null = null;
  get supported() { return !!findRecognition(); }
  start(h: SpeechHandlers) {
    const C = findRecognition();
    if (!C) { h.onError('Ce navigateur ne propose pas la reconnaissance vocale. Tapez votre commande.', true); h.onEnd(); return; }
    this.abort();
    const r = new C(); this.rec = r;
    r.lang = 'fr-FR'; r.continuous = true; r.interimResults = true;
    r.onresult = (e) => { const all = Array.from(e.results); h.onText(all.map((x) => x[0].transcript).join(' ').replace(/\s+/g, ' ').trim(), all.every((x) => x.isFinal)); };
    r.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') h.onError(refusal('Micro', ERRORS[e.error][0]), true); else if (e.error !== 'aborted') h.onError(...(ERRORS[e.error] ?? [`Reconnaissance vocale interrompue (${e.error}).`, false])); };
    r.onend = () => { if (this.rec === r) this.rec = null; h.onEnd(); };
    try { r.start(); } catch { this.rec = null; h.onError('Le micro est déjà utilisé.', false); h.onEnd(); }
  }
  stop() { this.rec?.stop(); }
  abort() { const r = this.rec; this.rec = null; if (r) { r.onresult = null; r.onerror = null; r.abort(); } }
}

const UNIT: [RegExp, string][] = [[/°C/g, 'degrés'], [/kmol\/h/g, 'kilomoles par heure'], [/kg\/h/g, 'kilogrammes par heure'], [/L\/min/g, 'litres par minute'], [/W\/m²\/K/g, 'watts par mètre carré et par kelvin'], [/kW\/K/g, 'kilowatts par kelvin'], [/K\/min/g, 'kelvins par minute'], [/kW\b/g, 'kilowatts'], [/m³/g, 'mètres cubes'], [/m²/g, 'mètres carrés'], [/m\/s/g, 'mètres par seconde'], [/mbar\b/g, 'millibars'], [/(\d) K(?![\p{L}\d-])/gu, '$1 kelvins'], [/(\d) s(?![\p{L}\d])/gu, '$1 secondes'], [/J\.A\.R\.V\.I\.S\./g, 'Jarvis']];
/** Texte prononçable : flèches, exposants et unités en toutes lettres. Les chiffres ne changent pas. */
export function speakable(t: string): string {
  let s = t.replace(/[\u202f\u00a0]/g, ' ').replace(/\s?·\s?10([⁻]?)([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, m: string, e: string) => ` fois 10 puissance ${m ? 'moins ' : ''}${e.replace(/./g, (c) => String('⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)))}`).replace(/ → /g, ' passe à ').replace(/ · /g, ', ').replace(/[«»*_`#]/g, '');
  for (const [r, w] of UNIT) s = s.replace(r, w);
  return s.replace(/\s+/g, ' ').trim();
}
export class BrowserTts implements TtsProvider {
  private onState: (speaking: boolean) => void;
  private current: SpeechSynthesisUtterance | null = null;
  constructor(onState: (speaking: boolean) => void = () => {}) { this.onState = onState; }
  get supported() { return typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined'; }
  /** Une voix française installée sur l'appareil d'abord : elle marche hors ligne */
  private voice() { const fr = speechSynthesis.getVoices().filter((v) => /^fr/i.test(v.lang)), mark = (v: SpeechSynthesisVoice) => (/^fr[-_]FR$/i.test(v.lang) ? 4 : 0) + (/natural|premium|enhanced|am[ée]lior/i.test(v.name) ? 2 : 0) + (v.localService ? 1 : 0); return fr.sort((a, b) => mark(b) - mark(a))[0]; }
  /** Safari ne laisse parler une page qu'après une première lecture lancée par un geste : on la fait muette */
  unlock() { if (!this.supported || this.current) return; const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); }
  speak(text: string) {
    if (!this.supported) return;
    this.cancel();
    const u = new SpeechSynthesisUtterance(speakable(text)), v = this.voice(), end = () => { if (this.current === u) { this.current = null; this.onState(false); } };
    u.lang = 'fr-FR'; if (v) u.voice = v; u.rate = 1.05; u.onend = end; u.onerror = end;
    this.current = u; this.onState(true); speechSynthesis.speak(u);
  }
  cancel() { if (!this.supported) return; this.current = null; speechSynthesis.cancel(); this.onState(false); }
}

/** Niveau du micro (0 à 1) pour l'orbe. Le flux n'est ni enregistré ni transmis ici. */
export class MicMeter {
  private stream: MediaStream | null = null; private ctx: AudioContext | null = null; private an: AnalyserNode | null = null; private buf = new Uint8Array(512); private turn = 0;
  async start() {
    const me = ++this.turn;
    if (isWebKit()) return;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (me !== this.turn) { s.getTracks().forEach((t) => t.stop()); return; }
      this.stream = s; this.ctx = new AudioContext(); this.an = this.ctx.createAnalyser(); this.an.fftSize = 512; this.ctx.createMediaStreamSource(s).connect(this.an);
    } catch { /* sans niveau, l'orbe garde un simple état « écoute » */ }
  }
  level(): number { if (!this.an) return 0; this.an.getByteTimeDomainData(this.buf); let e = 0; for (const v of this.buf) e += ((v - 128) / 128) ** 2; return Math.min(1, 4 * Math.sqrt(e / this.buf.length)); }
  stop() { this.turn++; this.stream?.getTracks().forEach((t) => t.stop()); void this.ctx?.close().catch(() => {}); this.stream = null; this.ctx = null; this.an = null; }
}
