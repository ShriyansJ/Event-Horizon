import { CATS, type World } from './model';

const SHAPES: Record<string, string> = {
  overview: '<circle cx="12" cy="12" r="4.2"/><path d="M2.5 15.5C6 11.5 17 7 21.5 8.5"/>',
  storage: '<path d="M4 6h16v12H4zM4 14h16M7.5 16h.01"/>',
  large: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>',
  apps: '<path d="M4 5h16v14H4zM4 9h16"/>',
  dup: '<path d="M9 9h11v11H9zM15 9V4H4v11h5"/>',
  temp: '<path d="M7 4h10M7 20h10M8 4c0 5 8 5 8 8s-8 3-8 8M16 4c0 5-8 5-8 8s8 3 8 8"/>',
  bin: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>',
  settings: '<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
  well: '<ellipse cx="12" cy="6" rx="9" ry="2.5"/><path d="M3 6c6 2.5 8 7 8.3 14M21 6c-6 2.5-8 7-8.3 14M7 11.2c2.5 1 7.5 1 10 0"/>',
  folder: '<path d="M3.5 6h6l2 2.5h9V19h-17z"/>',
  games: '<path d="M7 8h10a4.5 4.5 0 0 1 4 6l-1 3c-1 2-3 1.5-4-.5L15 15H9l-1 1.5c-1 2-3 2.5-4 .5l-1-3a4.5 4.5 0 0 1 4-6zM8 10.5v2.5M6.7 11.7h2.6M16 11.7h.01"/>',
  video: '<path d="M4 6h16v12H4zM10.5 9.5v5l4-2.5z"/>',
  image: '<path d="M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17"/><circle cx="15.5" cy="9" r="1.2"/>',
  doc: '<path d="M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 12h6M9 15.5h6"/>',
  zip: '<path d="M5 4h14v16H5zM12 4v2M12 8v2M12 12v1.5M10.5 13.5h3v3h-3z"/>',
  other: '<circle cx="12" cy="12" r="7.5"/><path d="M9 12h.01M12 12h.01M15 12h.01"/>',
  audio: '<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 10.5v3"/>',
  search: '<circle cx="11" cy="11" r="5.5"/><path d="M15 15l5 5"/>',
  plus: '<path d="M12 6v12M6 12h12"/>', minus: '<path d="M6 12h12"/>',
  reset: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  open: '<path d="M9 5H5v14h14v-4M13 5h6v6M19 5l-8 8"/>',
  move: '<path d="M3.5 6h6l2 2.5h9V19h-17zM9 14h6M13 11.5l2.5 2.5-2.5 2.5"/>',
  info: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8h.01"/>',
  copy: '<path d="M9 8.5h10.5V20H9zM15 8.5V4H4.5v11.5H9"/>',
  enter: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12h7M12.5 9l3 3-3 3"/>',
  group: '<circle cx="7" cy="9" r="2.2"/><circle cx="15.5" cy="7" r="1.6"/><circle cx="17" cy="14.5" r="2.6"/><circle cx="9.5" cy="16.5" r="1.5"/>',
  grew: '<path d="M4 17l5.5-5.5 3.5 3.5L20 8M15 8h5v5"/>',
  keep: '<path d="M12 3.8l7 2.4v5.3c0 4.3-2.9 7.3-7 8.7-4.1-1.4-7-4.4-7-8.7V6.2z"/>',
  left: '<path d="M14.5 6l-6 6 6 6"/>', right: '<path d="M9.5 6l6 6-6 6"/>', play: '<path d="M8 5.5v13l10-6.5z" fill="currentColor"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
};

document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${Object.entries(SHAPES).map(([k, v]) => `<symbol id="${k}" viewBox="0 0 24 24">${v}</symbol>`).join('')}</defs></svg>`);

export const icon = (name: string, color = '') => `<svg class="i" aria-hidden="true"${color ? ` style="color:${color}"` : ''}><use href="#${name}"/></svg>`;
export const iconOf = (w: World) => w.group ? 'group' : w.audio ? 'audio' : w.folder && w.cat !== 0 && w.cat !== 2 ? 'folder' : CATS[w.cat].key;
export const markOf = (w: World) => icon(iconOf(w), CATS[w.cat].color);
