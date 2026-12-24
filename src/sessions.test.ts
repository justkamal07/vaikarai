import { describe, expect, it } from 'vitest';
import { PRACTICE_DAYS, dayKey, emptyLog, heard, parseLog, resumePosition, summarise, type Log } from './sessions';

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

  it('keys days by local date', () => {
    expect(dayKey(new Date(2026, 11, 5, 0, 5).getTime())).toBe('2026-12-05');
  });
});
