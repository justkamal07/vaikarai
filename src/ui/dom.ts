const NS = 'http://www.w3.org/2000/svg';

export const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
};

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

export function button(className: string, label: string, onClick: () => void, icon = '') {
  const node = el('button', className);
  node.type = 'button';
  if (icon) {
    node.setAttribute('aria-label', label);
    node.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="${icon}"/></svg>`;
  } else node.textContent = label;
  node.addEventListener('click', onClick);
  return node;
}

export const ICON = {
  close: 'M6 6l12 12M18 6L6 18',
  earlier: 'M14.500 5.500L8 12l6.500 6.500',
  later: 'M9.500 5.500L16 12l-6.500 6.500',
};

export const dateOf = (ms: number) =>
  new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
export const fullDateOf = (ms: number) =>
  new Date(ms).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const timeOf = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
export const spanOf = ({ startedAt, endedAt }: { startedAt: number; endedAt: number }) => {
  const [from, to] = [timeOf(startedAt), timeOf(endedAt)];
  if (from === to) return from;
  // 4:32 to 5:00 am, but 11:50 am to 12:18 pm
  return `${from.slice(-2) === to.slice(-2) ? from.slice(0, -3) : from} to ${to}`;
};
