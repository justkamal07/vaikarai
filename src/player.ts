import soundUrl from './audio/guided-gratitude-meditation.m4a?url';
import levelsUrl from './audio/levels.bin?url';

export type Status = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error';

/** Known up front so the page can speak before the file's metadata arrives. */
export const SECONDS = 1656.3;
const LEVELS_PER_SECOND = 10;

type Listener = (player: Player) => void;

/**
 * A plain <audio> element on purpose: it keeps playing with the phone locked,
 * which is how most people will meditate. The horn's glow reads a pre-measured
 * loudness file so nothing has to tap the live signal.
 */
export class Player {
  status: Status = 'idle';
  /** Called with real seconds heard since the last call. */
  onHeard: (seconds: number) => void = () => {};

  private readonly audio = new Audio();
  private readonly listeners = new Set<Listener>();
  private levels: Uint8Array | null = null;
  private lastTick = 0;
  private pendingSeek = 0;
  private wanted = false;

  constructor() {
    const a = this.audio;
    a.preload = 'metadata';
    a.src = soundUrl;
    a.addEventListener('playing', () => {
      this.lastTick = a.currentTime;
      this.set('playing');
    });
    a.addEventListener('waiting', () => this.wanted && this.set('loading'));
    a.addEventListener('pause', () => {
      if (a.ended) return;
      this.tick();
      this.wanted = false;
      if (this.status === 'playing' || this.status === 'loading') this.set('paused');
    });
    a.addEventListener('ended', () => {
      this.tick();
      this.wanted = false;
      this.set('ended');
    });
    a.addEventListener('error', () => {
      // A failed metadata preload is silent; it only matters once someone presses play.
      if (this.wanted) this.fail();
    });
    a.addEventListener('timeupdate', () => this.tick());
    a.addEventListener('seeking', () => (this.lastTick = a.currentTime));
    a.addEventListener('loadedmetadata', () => {
      if (this.pendingSeek) a.currentTime = this.pendingSeek;
      this.pendingSeek = 0;
      this.emit();
    });
    this.mediaSession();
  }

  get duration() {
    return Number.isFinite(this.audio.duration) ? this.audio.duration : SECONDS;
  }
  get time() {
    return this.pendingSeek || this.audio.currentTime;
  }
  get progress() {
    return Math.min(1, this.time / this.duration);
  }
  get running() {
    return this.status === 'playing' || this.status === 'loading';
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    fn(this);
  }

  async play() {
    const a = this.audio;
    if (this.status === 'error') a.load();
    if (this.status === 'ended') a.currentTime = 0;
    this.wanted = true;
    this.set('loading');
    void this.loadLevels();
    try {
      await a.play();
    } catch (err) {
      // AbortError only means pause was pressed before the sound got going.
      if ((err as DOMException).name === 'AbortError' || !this.wanted) return;
      if ((err as DOMException).name === 'NotAllowedError') {
        this.wanted = false;
        this.set('paused');
      } else this.fail();
    }
  }

  pause() {
    this.wanted = false;
    this.audio.pause();
    if (this.status === 'loading') this.set('paused');
  }

  toggle() {
    if (this.running) this.pause();
    else void this.play();
  }

  /** From the first groove, already turning. */
  replay() {
    this.seek(0);
    if (!this.running) void this.play();
  }

  seek(seconds: number) {
    const to = Math.min(this.duration - 0.5, Math.max(0, seconds));
    if (this.audio.readyState >= 1) {
      this.audio.currentTime = to;
      this.lastTick = to;
    } else this.pendingSeek = to;
    if (this.status === 'ended') this.status = 'paused';
    this.emit();
  }

  /** Start fetching sound the moment someone reaches for the key. */
  warm() {
    this.audio.preload = 'auto';
    void this.loadLevels();
  }

  /** Loudness right now, 0 to 1. */
  level(): number {
    if (this.status !== 'playing' || !this.levels) return 0;
    const at = this.audio.currentTime * LEVELS_PER_SECOND;
    const i = Math.floor(at);
    const a = this.levels[i] ?? 0;
    const b = this.levels[i + 1] ?? a;
    return (a + (b - a) * (at - i)) / 255;
  }

  private tick() {
    const now = this.audio.currentTime;
    const step = now - this.lastTick;
    this.lastTick = now;
    // Locked phones can space ticks seconds apart; anything larger is a jump.
    if (step > 0 && step < 15) this.onHeard(step);
    this.emit();
  }

  async loadLevels() {
    if (this.levels) return this.levels;
    try {
      const res = await fetch(levelsUrl);
      if (res.ok) this.levels = new Uint8Array(await res.arrayBuffer());
    } catch {
      // The horn stays dim. The record still plays.
    }
    return this.levels;
  }

  private fail() {
    this.wanted = false;
    this.set('error');
  }
  private set(status: Status) {
    this.status = status;
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = this.running ? 'playing' : status === 'paused' ? 'paused' : 'none';
    }
    this.emit();
  }
  private emit() {
    for (const fn of this.listeners) fn(this);
  }

  private mediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    ms.metadata = new MediaMetadata({
      title: 'Guided Gratitude Meditation',
      artist: 'Vaikarai',
      album: 'Side A, in Tamil',
      artwork: [{ src: '/artwork.jpg', sizes: '1024x1024', type: 'image/jpeg' }],
    });
    ms.setActionHandler('play', () => void this.play());
    ms.setActionHandler('pause', () => this.pause());
    ms.setActionHandler('seekbackward', (d) => this.seek(this.time - (d.seekOffset ?? 15)));
    ms.setActionHandler('seekforward', (d) => this.seek(this.time + (d.seekOffset ?? 15)));
    ms.setActionHandler('previoustrack', () => this.replay());
    ms.setActionHandler('seekto', (d) => d.seekTime != null && this.seek(d.seekTime));
  }
}
