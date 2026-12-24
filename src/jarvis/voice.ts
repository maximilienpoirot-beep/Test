/** Appui pour parler : écoute, coupe la parole en cours, transmet la phrase à la session. */
import { onReply, submit } from './session';
import { useJarvis } from './store';
import { BrowserTts, MicMeter, WebSpeechInput, type SpeechInput } from './voiceIO';

const input: SpeechInput = new WebSpeechInput(), tts = new BrowserTts((speaking) => useJarvis.setState({ speaking })), meter = new MicMeter();
export const micLevel = () => meter.level();
export const canListen = () => input.supported;
export const stopSpeaking = () => tts.cancel();
let send = false;

export function startListening() {
  if (useJarvis.getState().listening) return;
  tts.cancel(); send = false;
  let heard = '', failed: string | null = null;
  useJarvis.setState({ listening: true, heard: '', voiceError: null });
  void meter.start();
  input.start({
    onText: (t) => { heard = t; useJarvis.setState({ heard: t }); },
    onError: (m) => { failed = m; },
    onEnd: () => {
      meter.stop();
      useJarvis.setState({ listening: false, heard: '', voiceError: failed });
      if (failed) useJarvis.setState({ open: true });
      else if (send && heard) { useJarvis.setState({ open: true }); void submit(heard); }
    },
  });
}
/** Fin de l'appui : la phrase est envoyée dès que la reconnaissance la rend */
export function stopListening() { if (!useJarvis.getState().listening) return; send = true; input.stop(); }
export function cancelListening() { if (!useJarvis.getState().listening) return; send = false; input.abort(); meter.stop(); useJarvis.setState({ listening: false, heard: '' }); }

export function startVoice(): () => void {
  // Chrome ne charge la liste des voix qu'après un premier appel
  if (tts.supported) speechSynthesis.getVoices();
  const unlock = () => tts.unlock();
  window.addEventListener('click', unlock, { once: true });
  const off = onReply((t) => { const s = useJarvis.getState(); if (!s.muted && !s.listening) tts.speak(t); }), off2 = useJarvis.subscribe((s, p) => { if ((s.muted && !p.muted) || (s.busy && !p.busy)) tts.cancel(); });
  return () => { window.removeEventListener('click', unlock); off(); off2(); tts.cancel(); cancelListening(); };
}
