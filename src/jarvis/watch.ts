/** Branche la surveillance sur le store : chaque résultat du moteur est examiné, une seule alerte est affichée. */
import { useApp } from '../store';
import { engine } from '../store/engine';
import { findFix } from './corrections';
import { detect, ProactiveMonitor, signalKey, ThermalTrend, type Signal } from './proactiveMonitor';
import { nameOf } from './report';
import { callTool, llmNote, say } from './session';
import { useJarvis } from './store';

const monitor = new ProactiveMonitor(), trend = new ThermalTrend();
let signals: Signal[] = [], shown = '', request = 0;

function publish(s: Signal | null) {
  const k = s ? `${signalKey(s)}:${s.level}` : '', old = useJarvis.getState().notice;
  if (!s) { shown = ''; if (old) useJarvis.setState({ notice: null }); return; }
  if (k === shown) { if (old && old.signal !== s) useJarvis.setState({ notice: { ...old, signal: s } }); return; }
  shown = k;
  const me = ++request, { fs } = useApp.getState();
  useJarvis.setState({ notice: { signal: s, fix: null, searching: true } });
  if (useJarvis.getState().voiceAlerts) say(`${nameOf(fs, s.unitId ?? undefined)}. ${s.message}`);
  void findFix(fs, s, (f) => engine.solveScenario(f)).catch(() => null).then((fix) => {
    const n = useJarvis.getState().notice;
    // Le procédé a pu changer pendant la recherche : une correction périmée n'est pas proposée
    if (me === request && n) useJarvis.setState({ notice: { ...n, fix: useApp.getState().fs === fs ? fix : null, searching: false } });
  });
}
const tick = () => publish(useJarvis.getState().alertsOn ? monitor.update(signals, Date.now()) : null);
export const dismissNotice = () => publish(monitor.dismiss());

/** Applique la correction affichée : le clic vaut confirmation, la valeur exacte est écrite sur le bouton */
export async function applyFix() {
  const fix = useJarvis.getState().notice?.fix;
  if (!fix) return;
  dismissNotice();
  const entry = useJarvis.getState().add({ who: 'jarvis', text: '', via: 'local' }), o = await callTool(entry, 'update_unit_param', fix.input, true);
  useJarvis.getState().patch(entry, () => ({ text: o.say })); llmNote(`Correction acceptée par l'utilisateur : ${o.say}`); say(o.say);
  if (o.status !== 'ok') useApp.getState().setNotice({ text: o.say, error: true });
}

export function startWatch(): () => void {
  let load = useApp.getState().loadId;
  const look = (s: ReturnType<typeof useApp.getState>) => {
    if (s.loadId !== load) { load = s.loadId; monitor.reset(); trend.reset(); signals = []; }
    signals = s.result ? detect(s.fs, s.result, trend.update(s.result), s.dyn?.horizon) : [];
    tick();
  };
  look(useApp.getState());
  const off = useApp.subscribe((s, p) => { if (s.result !== p.result || s.loadId !== p.loadId) look(s); }), off2 = useJarvis.subscribe((s, p) => { if (s.alertsOn !== p.alertsOn) { if (!s.alertsOn) monitor.reset(); tick(); } }), timer = setInterval(tick, 2000);
  return () => { off(); off2(); clearInterval(timer); };
}
