/** The practice log. It lives in this browser's localStorage and goes nowhere else. */
import type { Status } from './player';

export const PRACTICE_DAYS = 48;
/** What fits on a card at a size people can read. */
export const NOTE_LENGTH = 140;
const KEY = 'vaikarai.v1';

/** Shorter than this is a stray press, not a sitting. */
export const MIN_SESSION_SECONDS = 60;
/** On a phone, the day's card is offered once this much has been heard. */
export const CARD_AFTER_SECONDS = 4 * 60;
/** Hearing this much counts as the whole record. */
const WHOLE = 0.8;
/** Coming back within this gap continues the same sitting. */
const SAME_SITTING_MS = 30 * 60 * 1000;

export interface Session {
  startedAt: number;
  endedAt: number;
  /** Seconds actually heard, not the distance the needle moved. */
  listened: number;
  whole: boolean;
}

export interface Log {
  sessions: Session[];
  /** Where the needle was left, and when. */
  position: number;
  positionAt: number;
  /** What someone was thankful for, by day. */
  notes: Record<string, string>;
}

export interface PracticeDay {
  key: string;
  startedAt: number;
  listened: number;
  whole: boolean;
  /** The day's longest sitting: when it began and when it ended. */
  sitting: Session;
}

export interface Summary {
  days: PracticeDay[];
  /** Days in the current round of 48. */
  roundDays: PracticeDay[];
  round: number;
  totalSeconds: number;
  recent: Session[];
}

export const emptyLog = (): Log => ({ sessions: [], position: 0, positionAt: 0, notes: {} });

export function dayKey(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function heard(log: Log, seconds: number, duration: number, now: number): Log {
  const last = log.sessions.at(-1);
  const continues =
    last && now - last.endedAt < SAME_SITTING_MS && dayKey(last.startedAt) === dayKey(now);
  const base: Session = continues
    ? last
    : { startedAt: now - seconds * 1000, endedAt: now, listened: 0, whole: false };
  const listened = base.listened + seconds;
  const next: Session = {
    ...base,
    endedAt: now,
    listened,
    whole: base.whole || (duration > 0 && listened >= duration * WHOLE),
  };
  return { ...log, sessions: [...(continues ? log.sessions.slice(0, -1) : log.sessions), next] };
}

export function summarise(log: Log): Summary {
  const kept = log.sessions.filter((s) => s.listened >= MIN_SESSION_SECONDS);
  const byDay = new Map<string, PracticeDay>();
  for (const s of kept) {
    const key = dayKey(s.startedAt);
    const day = byDay.get(key);
    if (day) {
      day.listened += s.listened;
      day.whole ||= s.whole;
      if (s.listened > day.sitting.listened) day.sitting = s;
    } else {
      byDay.set(key, { key, startedAt: s.startedAt, listened: s.listened, whole: s.whole, sitting: s });
    }
  }
  const days = [...byDay.values()].sort((a, b) => a.startedAt - b.startedAt);
  const round = Math.max(1, Math.ceil(days.length / PRACTICE_DAYS));
  return {
    days,
    round,
    roundDays: days.slice((round - 1) * PRACTICE_DAYS),
    totalSeconds: kept.reduce((sum, s) => sum + s.listened, 0),
    recent: kept.toReversed(),
  };
}

/** Today's card, or the last sitting's. */
export type Offer = 'share' | 'previous';

/**
 * What the button above the player offers. The end of the record offers today's card everywhere.
 * A phone also offers it part-way through and, before today's practice, the previous session.
 */
export function offerFor(days: PracticeDay[], status: Status, onPhone: boolean, now: number): Offer | null {
  const last = days.at(-1);
  if (!last || status === 'error') return null; // The words about what went wrong need the room.
  if (last.key === dayKey(now) && (status === 'ended' || (onPhone && last.listened >= CARD_AFTER_SECONDS))) return 'share';
  return onPhone && status === 'idle' ? 'previous' : null;
}

/** One note a day, on that day's card. Clearing it takes it off again. */
export function withNote(log: Log, key: string, text: string): Log {
  const { [key]: _, ...notes } = log.notes;
  const note = text.trim().slice(0, NOTE_LENGTH);
  return { ...log, notes: note ? { ...notes, [key]: note } : notes };
}

export interface CardDay {
  day: PracticeDay;
  /** Its place in the round of 48. */
  n: number;
  /** The branch as it stood that day. */
  grown: PracticeDay[];
}

export function cardFor(days: PracticeDay[], key: string): CardDay | null {
  const at = days.findIndex((d) => d.key === key);
  if (at < 0) return null;
  const n = (at % PRACTICE_DAYS) + 1;
  return { day: days[at]!, n, grown: days.slice(at + 1 - n, at + 1) };
}

/** Pick up where the needle stopped, but only the same day. A new morning starts at the beginning. */
export function resumePosition(log: Log, duration: number, now: number): number {
  if (!log.position || dayKey(log.positionAt) !== dayKey(now)) return 0;
  return log.position < duration - 5 ? log.position : 0;
}

const isSession = (s: unknown): s is Session => {
  const v = s as Session | null;
  return (
    !!v &&
    [v.startedAt, v.endedAt, v.listened].every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    typeof v.whole === 'boolean'
  );
};

function parseNotes(data: unknown): Record<string, string> {
  if (!data || typeof data !== 'object') return {};
  return Object.fromEntries(
    Object.entries(data).filter(([key, note]) => /^\d{4}-\d\d-\d\d$/.test(key) && typeof note === 'string' && note),
  );
}

export function parseLog(raw: string | null): Log {
  if (!raw) return emptyLog();
  try {
    const data = JSON.parse(raw) as Partial<Log> | null;
    return {
      sessions: Array.isArray(data?.sessions) ? data.sessions.filter(isSession) : [],
      position: Number(data?.position) || 0,
      positionAt: Number(data?.positionAt) || 0,
      notes: parseNotes(data?.notes),
    };
  } catch {
    return emptyLog();
  }
}

/** Storage can be blocked or full. The record should still play, so failures stay quiet. */
export const store = {
  read(): Log {
    try {
      return parseLog(localStorage.getItem(KEY));
    } catch {
      return emptyLog();
    }
  },
  write(log: Log): boolean {
    try {
      localStorage.setItem(KEY, JSON.stringify(log));
      return true;
    } catch {
      return false;
    }
  },
  watch(fn: () => void) {
    addEventListener('storage', (e) => {
      if (e.key === KEY || e.key === null) fn();
    });
  },
};
