import type { Stage } from '../scene/stage';
import { el } from './dom';

/** Open the site with ?speed to see how it runs on the phone in your hand. Nothing is sent anywhere. */
export function showSpeed(stage: () => Stage | null) {
  const box = el('pre', 'speed');
  document.body.append(box);
  const began = performance.now();
  let live = 0;
  let frames = 0;
  let last = began;
  let since = began;
  let worst = 0;
  let worstEver = 0;
  const beat = (now: number) => {
    requestAnimationFrame(beat);
    if (!live && document.documentElement.dataset.view) live = now;
    worst = Math.max(worst, now - last);
    if (live && now - live > 1000) worstEver = Math.max(worstEver, now - last);
    last = now;
    frames++;
    if (now - since < 1000) return;
    const s = stage();
    box.textContent = [
      `${Math.round((frames * 1000) / (now - since))} fps   worst ${Math.round(worst)} ms   ever ${Math.round(worstEver)} ms`,
      `${s?.report() ?? document.documentElement.dataset.view ?? 'loading'}   live at ${(live / 1000).toFixed(1)} s`,
      `${innerWidth} x ${innerHeight} @${devicePixelRatio}`,
    ].join('\n');
    [frames, worst, since] = [0, 0, now];
  };
  requestAnimationFrame(beat);
  document.addEventListener('visibilitychange', () => (last = since = performance.now()));
}
