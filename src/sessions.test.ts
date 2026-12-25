import { describe, expect, it } from 'vitest';
import { CARD_AFTER_SECONDS, NOTE_LENGTH, PRACTICE_DAYS, cardFor, dayKey, emptyLog, heard, offerFor, parseLog, resumePosition, summarise, withNote, type Log } from './sessions';
import type { Status } from './player';

const DURATION = 1656;
const at = (day: number, h = 4, m = 40) => new Date(2026, 0, day, h, m).getTime();
const listen = (log: Log, day: number, seconds: number, h = 4) => heard(log, seconds, DURATION, at(day, h));

describe('practice log', () => {
  it('joins ticks from one sitting into one session', () => {
    let log = emptyLog();
    for (let i = 0; i < 100; i++) log = heard(log, 1, DURATION, at(1) + i * 1000);
    expect(log.sessions).toHaveLength(1);
    expect(log.sessions[0]!.listened).toBe(100);
  });

  it('starts a new session after a long gap or on a new date', () => {
    let log = listen(emptyLog(), 1, 100);
    log = listen(log, 1, 100, 9);
    log = listen(log, 2, 100);
    expect(log.sessions).toHaveLength(3);
    expect(summarise(log).days).toHaveLength(2);
  });

  it('splits a sitting that crosses midnight', () => {
    let log = emptyLog();
    const start = new Date(2026, 0, 1, 23, 58).getTime();
    for (let i = 1; i <= 240; i++) log = heard(log, 1, DURATION, start + i * 1000);
    expect(summarise(log).days.map((d) => d.key)).toEqual(['2026-01-01', '2026-01-02']);
  });

  it('keeps the start and end of the longest sitting of the day', () => {
    let log = emptyLog();
    for (let i = 1; i <= 1500; i++) log = heard(log, 1, DURATION, at(1) + i * 1000);
    log = listen(log, 1, 200, 21);
    const { sitting } = summarise(log).days[0]!;
    expect(sitting.startedAt).toBe(at(1));
    expect(sitting.endedAt).toBe(at(1) + 1500 * 1000);
  });

  it('ignores a stray press', () => {
    expect(summarise(listen(emptyLog(), 1, 12)).days).toHaveLength(0);
  });

  it('marks the record whole only when most of it was heard', () => {
    expect(summarise(listen(emptyLog(), 1, 600)).days[0]!.whole).toBe(false);
    expect(summarise(listen(emptyLog(), 1, 1500)).days[0]!.whole).toBe(true);
  });

  it('begins a second round after 48 days', () => {
    let log = emptyLog();
    for (let d = 1; d <= PRACTICE_DAYS; d++) log = listen(log, d, 1500);
    expect(summarise(log)).toMatchObject({ round: 1 });
    expect(summarise(log).roundDays).toHaveLength(48);
    log = listen(log, PRACTICE_DAYS + 1, 1500);
    expect(summarise(log)).toMatchObject({ round: 2 });
    expect(summarise(log).roundDays).toHaveLength(1);
  });

  it('resumes the same day and rewinds the next', () => {
    const log = { ...emptyLog(), position: 300, positionAt: at(1) };
    expect(resumePosition(log, DURATION, at(1, 6))).toBe(300);
    expect(resumePosition(log, DURATION, at(2))).toBe(0);
    expect(resumePosition({ ...log, position: DURATION - 1 }, DURATION, at(1, 6))).toBe(0);
  });

  it('survives damaged storage', () => {
    expect(parseLog('{nope')).toEqual(emptyLog());
    expect(parseLog('null')).toEqual(emptyLog());
    expect(parseLog('{"sessions":[{"startedAt":"x"},null]}').sessions).toEqual([]);
  });

  it('keeps one note a day and forgets a cleared one', () => {
    let log = withNote(emptyLog(), '2026-01-01', '  Amma, for the early coffee ');
    log = withNote(log, '2026-01-02', 'அப்பாவுக்கு நன்றி');
    expect(log.notes).toEqual({ '2026-01-01': 'Amma, for the early coffee', '2026-01-02': 'அப்பாவுக்கு நன்றி' });
    expect(parseLog(JSON.stringify(log)).notes).toEqual(log.notes);
    expect(withNote(log, '2026-01-01', '   ').notes).toEqual({ '2026-01-02': 'அப்பாவுக்கு நன்றி' });
    expect(withNote(log, '2026-01-01', 'x'.repeat(500)).notes['2026-01-01']).toHaveLength(NOTE_LENGTH);
  });

  it('reads logs saved before notes existed, and drops damaged notes', () => {
    expect(parseLog('{"sessions":[],"position":5,"positionAt":6}').notes).toEqual({});
    expect(parseLog('{"notes":{"2026-01-01":7,"__proto__":"x","2026-01-02":"ok"}}').notes).toEqual({ '2026-01-02': 'ok' });
  });

  it('keeps notes when more is heard', () => {
    const log = withNote(listen(emptyLog(), 1, 100), '2026-01-01', 'Rain');
    expect(listen(log, 1, 100).notes).toEqual({ '2026-01-01': 'Rain' });
  });

  it('draws each card with the branch as it stood that day', () => {
    let log = emptyLog();
    for (let d = 1; d <= PRACTICE_DAYS + 3; d++) log = listen(log, d, 1500);
    const { days } = summarise(log);
    expect(cardFor(days, days[16]!.key)).toMatchObject({ n: 17, grown: { length: 17 } });
    expect(cardFor(days, days[47]!.key)).toMatchObject({ n: 48, grown: { length: 48 } });
    expect(cardFor(days, days[49]!.key)).toMatchObject({ n: 2, grown: [days[48], days[49]] });
    expect(cardFor(days, '1999-01-01')).toBeNull();
  });

  it('offers the previous session, then today\u2019s card after four minutes, on a phone', () => {
    const phone = (log: Log, status: Status, day = 2) => offerFor(summarise(log).days, status, true, at(day));
    expect(phone(emptyLog(), 'idle')).toBeNull();
    const before = listen(emptyLog(), 1, 1500);
    expect(phone(before, 'idle')).toBe('previous');
    expect(phone(before, 'playing')).toBeNull();
    const short = listen(before, 2, CARD_AFTER_SECONDS - 1);
    expect(phone(short, 'playing')).toBeNull();
    const reached = listen(short, 2, 1);
    for (const status of ['playing', 'paused', 'loading', 'ended', 'idle'] as const) expect(phone(reached, status)).toBe('share');
    expect(phone(reached, 'error')).toBeNull();
    expect(phone(reached, 'idle', 3)).toBe('previous');
  });

  it('offers a card only at the end of the record elsewhere', () => {
    const { days } = summarise(listen(emptyLog(), 1, 1500));
    expect(offerFor(days, 'playing', false, at(1))).toBeNull();
    expect(offerFor(days, 'ended', false, at(1))).toBe('share');
    expect(offerFor(days, 'ended', false, at(2))).toBeNull();
    expect(offerFor(days, 'idle', false, at(2))).toBeNull();
  });

  it('keys days by local date', () => {
    expect(dayKey(new Date(2026, 11, 5, 0, 5).getTime())).toBe('2026-12-05');
  });
});
