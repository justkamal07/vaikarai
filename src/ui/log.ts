import { PRACTICE_DAYS, dayKey, type PracticeDay, type Session, type Summary } from '../sessions';
import { branch, type Picking } from './branch';
import { ICON, button, dateOf, el, spanOf } from './dom';

export function spokenLength(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export interface LogOptions {
  summary: Summary;
  noteFor: (key: string) => string;
  onOpen: (key: string) => void;
}

function row(s: Session, note: string, open: () => void) {
  const li = el('li');
  const entry = button('entry', '', open);
  entry.append(
    el('span', 'date', dateOf(s.startedAt)),
    note ? el('span', 'time thanks', note) : el('span', 'time', spanOf(s)),
    el('span', 'length', s.whole ? 'Whole record' : spokenLength(s.listened)),
  );
  entry.title = 'Open this day\u2019s card';
  li.append(entry);
  return li;
}

/** Fills the inlay card. It is rebuilt on each opening, so it never shows a stale day. */
export function renderLog(dialog: HTMLDialogElement, { summary, noteFor, onOpen }: LogOptions) {
  const { roundDays, days, round, totalSeconds, recent } = summary;
  const card = el('div', 'card');

  const spine = el('div', 'spine');
  spine.setAttribute('aria-hidden', 'true');
  const name = el('span', '', 'Vaikarai');
  const tamil = el('span', '', 'வைகறை');
  tamil.lang = 'ta';
  spine.append(name, tamil);

  const front = el('div', 'front');
  const title = el('h2', '', days.length ? `Day ${roundDays.length} of ${PRACTICE_DAYS}` : `${PRACTICE_DAYS} days`);
  title.id = 'log-title';
  title.tabIndex = -1;
  const total = days.length
    ? `${days.length} ${days.length === 1 ? 'day' : 'days'}, ${spokenLength(totalSeconds)} listened${round > 1 ? `. Branch ${round}.` : ''}`
    : 'Each day you listen, a leaf turns green.';
  const readout = el('p', 'readout', total);
  const picking: Picking = {
    noted: (day) => !!noteFor(day.key),
    rest: (day: PracticeDay | null, n: number) => {
      readout.textContent = day ? `Day ${n}: ${noteFor(day.key) || `${dateOf(day.startedAt)}, ${spokenLength(day.listened)}`}` : total;
    },
    open: (day) => onOpen(day.key),
  };
  const head = el('header');
  head.append(title, readout);
  front.append(head, branch('wide', roundDays, picking), branch('tall', roundDays, picking));

  const back = el('div', 'back');
  const foot = el('div', 'foot');
  if (recent.length) {
    const list = el('ol');
    list.setAttribute('aria-label', 'Recent sessions');
    const shown = new Set<string>();
    for (const s of recent.slice(0, 6)) {
      // Two sittings on one day share a card, so the note is shown once.
      const key = dayKey(s.startedAt);
      list.append(row(s, shown.has(key) ? '' : noteFor(key), () => onOpen(key)));
      shown.add(key);
    }
    back.append(list);
  } else {
    back.append(el('p', 'empty', 'Press play to begin the first one. A minute is enough to count.'));
  }
  foot.append(el('p', 'note', 'Kept in this browser only.'));
  if (days.length) foot.append(button('press', 'Share card', () => onOpen(days.at(-1)!.key)));
  back.append(foot);

  card.append(spine, front, back, button('close', 'Close sessions', () => dialog.close(), ICON.close));
  dialog.replaceChildren(card);
  return title;
}
