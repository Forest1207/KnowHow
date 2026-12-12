// Shared 20-point grid for the PDF toolbar and React side panels.
export const readerPaths = {
  ask: 'M5 3.5h10A2.5 2.5 0 0 1 17.5 6v6a2.5 2.5 0 0 1-2.5 2.5H9L5 18v-3.5A2.5 2.5 0 0 1 2.5 12V6A2.5 2.5 0 0 1 5 3.5ZM6.5 8h7M6.5 11h4',
  focus: 'M7 3H4a1 1 0 0 0-1 1v3m10-4h3a1 1 0 0 1 1 1v3M3 13v3a1 1 0 0 0 1 1h3m6 0h3a1 1 0 0 0 1-1v-3',
  collapse: 'M7 3v4H3m10-4v4h4M3 13h4v4m6 0v-4h4',
  note: 'M10 4H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-5M8 12l.5-2.5 7-7a1.4 1.4 0 0 1 2 2l-7 7Z',
  up: 'M4.5 12.5 10 7l5.5 5.5',
  down: 'M4.5 7.5 10 13l5.5-5.5',
  left: 'M12.5 4.5 7 10l5.5 5.5',
  right: 'M7.5 4.5 13 10l-5.5 5.5',
  send: 'M10 17V3.5M4 9.5l6-6 6 6',
  jump: 'M4.5 15.5l11-11M6 4.5h9.5V14',
  download: 'M10 2.5v10M6 8.5l4 4 4-4M3 13v3.5h14V13',
  minus: 'M3.5 10h13',
  plus: 'M3.5 10h13M10 3.5v13',
  width: 'M2 4v12M18 4v12M5 10h10M8 7l-3 3 3 3M12 7l3 3-3 3',
  page: 'M7 3H3v4M13 3h4v4M3 13v4h4M17 13v4h-4M8 7h4v6H8z'
};

export function readerIcon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('class', 'reader-symbol');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', readerPaths[name]);
  svg.append(path);
  return svg;
}
