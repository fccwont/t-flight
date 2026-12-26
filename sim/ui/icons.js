// Line icons (24×24, stroke = currentColor) for the menus, top dock and HUD. Drawn for T-Flight (no external set).
const P = {
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  plane: '<path d="M21 15.5 13 11V5.5a1.5 1.5 0 0 0-3 0V11l-8 4.5V17l8-2.5V19l-2.5 1.8V22l4-1.2 4 1.2v-1.2L13 19v-4.5l8 2.5z"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z"/>',
  check: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="m8 12 3 3 5-6"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.2 1.2L6.8 5M3.5 12l1.2 1.2 2.1-2.2M3.5 18l1.2 1.2 2.1-2.2"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  map: '<path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6z"/><path d="M9 4v14M15 6v14"/>',
  camera: '<path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h9A1.5 1.5 0 0 1 15 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 3 16.5z"/><path d="m15 10.5 6-3.5v10l-6-3.5"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/><circle cx="12" cy="12" r="6.5"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 5.2a3 3 0 0 1 0 5.8M17.5 14c2.1.6 3.5 2.4 3.5 5"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 9.5h.01M9.5 9.5h.01M13 9.5h.01M16.5 9.5h.01M6 12.5h.01M9.5 12.5h.01M13 12.5h.01M16.5 12.5h.01M8 15.5h8"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 7 9.5 4.25 4.25 0 0 0 7 18z"/>',
  wind: '<path d="M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h7"/>',
  engine: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2"/><path d="M12 3.5v6.5M4.6 16.3l5.6-3.3M19.4 16.3l-5.6-3.3"/>',
  fuel: '<path d="M5 20V5.5A1.5 1.5 0 0 1 6.5 4h6A1.5 1.5 0 0 1 14 5.5V20M3.5 20h12M14 9h2.2a1.3 1.3 0 0 1 1.3 1.3v6.2a1.5 1.5 0 0 0 3 0V8l-2.5-2.5"/><path d="M7.5 7.5h4v3h-4z"/>',
  rocket: '<path d="M12 3c3.5 2 5 5.5 5 9.5l-2.5 3.5h-5L7 12.5C7 8.5 8.5 5 12 3z"/><circle cx="12" cy="9.5" r="1.6"/><path d="M9.5 16 8 20.5M14.5 16l1.5 4.5M12 16v5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  warn: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.5h.01"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  suncloud: '<path d="M9.5 4.5v1.2M4.3 9.8h1.2M5.8 6l.9.9M13.3 6l-.9.9"/><path d="M6.8 12.2a3.2 3.2 0 0 1 5.7-2.6"/><path d="M8 20h9a3.5 3.5 0 0 0 .4-6.98A4.8 4.8 0 0 0 8.3 13 3.5 3.5 0 0 0 8 20z"/>',
  clouds: '<path d="M6.5 19h9.5a3.6 3.6 0 0 0 .5-7.17A5 5 0 0 0 6.9 11 4 4 0 0 0 6.5 19z"/><path d="M9.6 7.3A4.6 4.6 0 0 1 18.4 9a3.3 3.3 0 0 1 2.4 4.6"/>',
  rain: '<path d="M7 15h10a3.8 3.8 0 0 0 .5-7.57A5.2 5.2 0 0 0 7.4 7 4 4 0 0 0 7 15z"/><path d="m8.5 18-1 2.5M12.5 18l-1 2.5M16.5 18l-1 2.5"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
  sunrise: '<path d="M3 18h18M6.5 18a5.5 5.5 0 0 1 11 0"/><path d="M12 4v4M9.5 6.5 12 4l2.5 2.5M4.2 11.2l1.4 1M19.8 11.2l-1.4 1M5 21.5h14"/>',
  gauge: '<path d="M4.2 17.5a9 9 0 1 1 15.6 0"/><path d="m12 13.5 4-5"/><circle cx="12" cy="13.5" r="1.3"/><path d="M6.5 13.5h1M12 6.5v1M16.5 13.5h1"/>',
  alt: '<path d="m2.5 19.5 6-9 4 5.5 2.5-3 6.5 6.5z"/><path d="M17 3v7M14.8 5.2 17 3l2.2 2.2"/>',
  heading: '<circle cx="12" cy="12" r="9"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21"/><path d="m12 7.5 2.5 7-2.5-1.5-2.5 1.5z"/>',
  ap: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 15V9.5l2 3.5 2-3.5V15M14.5 15V9h2.2a1.8 1.8 0 0 1 0 3.6h-2.2"/>',
  config: '<path d="M3 12h10l7-3"/><circle cx="7" cy="17" r="2"/><circle cx="15" cy="17" r="2"/><path d="M7 12v3M15 12v3"/>',
};
export function icon(name, cls = '') {
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || P.info}</svg>`;
}
// replace <i data-icon="…"> placeholders (and the emoji <i> of buttons that carry data-icon on the button)
export function applyIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    const i = el.tagName === 'I' ? el : el.querySelector('i');
    if (i) i.outerHTML = icon(el.dataset.icon);
  }
}
