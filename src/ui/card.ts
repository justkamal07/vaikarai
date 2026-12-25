import { NOTE_LENGTH, PRACTICE_DAYS, cardFor, dayKey, type CardDay, type PracticeDay } from '../sessions';
import { ICON, button, el } from './dom';
import { LEADING, NOTE, PICTURE, cardFile, drawCard, fitNote, noteFace, type CardContent } from './picture';

export interface CardOptions {
  days: PracticeDay[];
  /** The day to open on. */
  key: string;
  noteFor: (key: string) => string;
  /** Returns false when the browser would not store it. */
  keepNote: (key: string, note: string) => boolean;
  onBack: () => void;
  /** Whether the record is playing now, so today has no end yet. */
  playing: () => boolean;
}

const canSharePictures = () => {
  try {
    return navigator.canShare({ files: [new File(['a'], 'a.jpg', { type: 'image/jpeg' })] });
  } catch {
    return false;
  }
};

/** One day's card: write on it, then send it. The picture on screen is the picture that is sent. */
export function renderCard(dialog: HTMLDialogElement, { days, key, noteFor, keepNote, onBack, playing }: CardOptions) {
  const shares = canSharePictures();
  const root = el('div', 'card compose');

  const picture = el('div', 'picture');
  const canvas = el('canvas');
  canvas.setAttribute('role', 'img');
  const field = el('textarea');
  field.maxLength = NOTE_LENGTH;
  field.spellcheck = false; // Names, and Tamil, would be marked as mistakes on the card.
  field.setAttribute('aria-label', 'Your note');
  field.setAttribute('aria-describedby', 'card-hint');
  const place = { left: NOTE.x / PICTURE.w, top: NOTE.y / PICTURE.h, width: NOTE.w / PICTURE.w, height: NOTE.h / PICTURE.h };
  for (const [side, share] of Object.entries(place)) field.style.setProperty(side, `${share * 100}%`);
  field.style.lineHeight = String(LEADING);
  picture.append(canvas, field);

  const title = el('h2');
  title.id = 'log-title';
  title.tabIndex = -1;
  const earlier = button('step', 'The day before', () => turn(-1), ICON.earlier);
  const later = button('step', 'The day after', () => turn(1), ICON.later);
  const head = el('header');
  head.append(earlier, title, later, button('close', 'Close', () => dialog.close(), ICON.close));
  if (days.length < 2) earlier.hidden = later.hidden = true;

  const hint = el('p', 'note');
  hint.id = 'card-hint';
  hint.setAttribute('role', 'status');
  const send = button('press', shares ? 'Share' : 'Save picture', () => void share());
  const back = button('quiet', 'All sessions', () => {
    keep();
    onBack();
  });
  const actions = el('div', 'actions');
  actions.append(send, back);
  const side = el('div', 'side');
  side.append(head, hint, actions);

  root.append(picture, side);

  let card: CardDay;
  let ready: Promise<File> | null = null;
  let timer = 0;
  let drawnWithNote = false;
  const content = (): CardContent => ({
    ...card,
    note: field.value.trim(),
    listening: card.day.key === dayKey(Date.now()) && playing(),
    noted: (d) => (d.key === card.day.key ? !!field.value.trim() : !!noteFor(d.key)),
  });

  function size() {
    const { size, lines } = fitNote(field.value || field.placeholder);
    const { style, weight, family } = noteFace(field.value);
    field.style.font = `${style} ${weight} ${((field.value ? size : Math.min(size, 60)) / PICTURE.w) * 100}cqw/${LEADING} ${family}`;
    return lines;
  }

  function paint() {
    drawnWithNote = !!field.value.trim();
    return drawCard(canvas, content(), true);
  }

  function keep() {
    clearTimeout(timer);
    if (field.value.trim() === noteFor(card.day.key)) return;
    if (!keepNote(card.day.key, field.value)) hint.textContent = 'This browser will not store notes, so share the card to keep it.';
  }

  /** Made ahead of the press: phones only open the share sheet straight after a touch. */
  const make = () => {
    ready = cardFile(content());
    ready.catch(() => {});
    return ready;
  };

  function show(next: CardDay) {
    card = next;
    title.textContent = `Day ${card.n}`;
    canvas.setAttribute('aria-label', `The card for day ${card.n} of ${PRACTICE_DAYS}, with an olive branch of ${card.n} grown ${card.n === 1 ? 'leaf' : 'leaves'}`);
    const today = card.day.key === dayKey(Date.now());
    field.placeholder = today ? 'Thank someone, or a moment from today' : 'Thank someone, or a moment from that day';
    field.value = noteFor(card.day.key);
    hint.textContent = 'Your note is kept with this day, in this browser only.';
    const at = days.indexOf(card.day);
    earlier.disabled = at <= 0;
    later.disabled = at >= days.length - 1;
    size();
    void paint().then(size);
    make();
  }

  function turn(by: number) {
    keep();
    const next = days[days.indexOf(card.day) + by];
    if (next) show(cardFor(days, next.key)!);
  }

  field.addEventListener('input', () => {
    // Keep the note inside its place on the card, however it was typed or pasted.
    if (size().length > 9) {
      field.value = field.value.replace(/\n+/g, ' ');
      size();
    }
    ready = null;
    // The words are the text field's own. The picture under them only changes when the olive comes or goes.
    if (!!field.value.trim() !== drawnWithNote) paint();
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      keep();
      make();
    }, 600);
  });
  field.addEventListener('blur', keep);
  dialog.addEventListener('close', keep, { once: true });

  async function share() {
    keep();
    try {
      const file = await (ready ?? make());
      if (shares) await navigator.share({ files: [file] });
      else download(file);
      hint.textContent = shares ? 'Shared, and saved with this day.' : 'Saved to your downloads, and with this day.';
    } catch (err) {
      if ((err as DOMException).name === 'AbortError') return; // They closed the share sheet.
      hint.textContent = 'The card could not be shared. Try again.';
      ready = null;
    }
  }

  dialog.replaceChildren(root);
  show(cardFor(days, key) ?? cardFor(days, days.at(-1)!.key)!);
  // On a phone, focusing the field would throw the keyboard up before the card has been seen.
  (matchMedia('(pointer: fine)').matches ? field : title).focus({ preventScroll: true });
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  const link = el('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
