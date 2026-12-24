/** The plate's own sound: a short knock of brass on wood, synthesised so there is nothing to load. */
let ctx: AudioContext | null = null;

export function clunk(down: boolean) {
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
    const t = ctx.currentTime + 0.005;
    const out = ctx.createGain();
    out.gain.value = down ? 0.16 : 0.1;
    out.connect(ctx.destination);

    const length = 0.06;
    const noise = ctx.createBufferSource();
    const buffer = ctx.createBuffer(1, ctx.sampleRate * length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 5;
    noise.buffer = buffer;
    const tone = ctx.createBiquadFilter();
    tone.type = 'bandpass';
    tone.frequency.value = down ? 1500 : 2300;
    tone.Q.value = 0.9;
    noise.connect(tone).connect(out);
    noise.start(t);

    const body = ctx.createOscillator();
    const env = ctx.createGain();
    body.frequency.setValueAtTime(down ? 170 : 230, t);
    body.frequency.exponentialRampToValueAtTime(70, t + 0.07);
    env.gain.setValueAtTime(0.9, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    body.connect(env).connect(out);
    body.start(t);
    body.stop(t + 0.1);
    // Let go of the audio device; the meditation plays through its own element.
    setTimeout(() => void ctx?.suspend(), 260);
  } catch {
    // A silent plate is fine.
  }
}
