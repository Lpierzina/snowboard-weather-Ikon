// Original line icons for the HUD, drawn as inline SVG.

const svg = (body: string, size = 24): string =>
  `<svg class="ico" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICON = {
  'moxie-search': svg('<ellipse cx="12" cy="15.5" rx="4.2" ry="3.4" fill="currentColor"/><ellipse cx="5.6" cy="10.5" rx="1.7" ry="2.2" fill="currentColor"/><ellipse cx="9.6" cy="6.6" rx="1.7" ry="2.3" fill="currentColor"/><ellipse cx="14.4" cy="6.6" rx="1.7" ry="2.3" fill="currentColor"/><ellipse cx="18.4" cy="10.5" rx="1.7" ry="2.2" fill="currentColor"/>'),
  'moxie-recall': svg('<path d="M4 12a8 8 0 1 1 3 6.2"/><path d="M4 18v-5h5"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/>'),
  probe: svg('<path d="M12 21V11"/><circle cx="12" cy="8.5" r="2.2"/><path d="M6.5 5.2a8 8 0 0 0 0 6.6"/><path d="M17.5 5.2a8 8 0 0 1 0 6.6"/><path d="M3.4 3a12 12 0 0 0 0 11"/><path d="M20.6 3a12 12 0 0 1 0 11"/>'),
  'patrol-charge': svg('<path d="M12 2.5 21.5 12 12 21.5 2.5 12Z"/><path d="M12 7.5v5.5"/><circle cx="12" cy="16.2" r="1" fill="currentColor"/>'),
  'ridge-cannon': svg('<path d="M4 17.5 16.5 6l3 3L8 21"/><path d="M15 4.5 19.5 9"/><circle cx="6" cy="19" r="2.6"/><path d="M19 3l2-1M21 6h2M17.5 1.5v-1"/>'),
  drone: svg('<rect x="9" y="10" width="6" height="5" rx="1.5"/><path d="M9 12H5M15 12h4"/><path d="M2 8.5h6M16 8.5h6"/><path d="M5 12V8.5M19 12V8.5"/><circle cx="12" cy="17.5" r="1.2" fill="currentColor"/>'),
  snowcat: svg('<rect x="2" y="15" width="17" height="5" rx="2.5"/><path d="M4 15V9h6l3 6"/><path d="M10 9h4l3 6"/><path d="M19 13l3-2v8"/><circle cx="6" cy="17.5" r="0.8" fill="currentColor"/><circle cx="10.5" cy="17.5" r="0.8" fill="currentColor"/><circle cx="15" cy="17.5" r="0.8" fill="currentColor"/>'),
  helicopter: svg('<path d="M3 5h16"/><path d="M11 5v3"/><path d="M6 8h7c4 0 6 3 6 5.5S17.5 17 15 17H9c-2 0-3-1.5-3-3Z"/><path d="M6 11H2l-.5-3"/><path d="M8 20h9M10 17v3M15 17v3"/>'),
  map: svg('<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2Z"/><path d="M9 4v14M15 6v14"/>'),
  field: svg('<path d="M2 20 9 7l4 7 3-4 6 10Z"/><circle cx="17.5" cy="5.5" r="1.8"/>'),
  pause: svg('<rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/>'),
  play: svg('<path d="M7 4.5v15l12-7.5Z" fill="currentColor"/>'),
  help: svg('<circle cx="12" cy="12" r="9.5"/><path d="M9.2 9.2a2.9 2.9 0 1 1 4.3 2.5c-.9.5-1.5 1.1-1.5 2.3"/><circle cx="12" cy="17.3" r="0.9" fill="currentColor"/>'),
  gear: svg('<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>'),
  check: svg('<path d="M4.5 12.5 10 18 19.5 6.5"/>'),
  cross: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  query: svg('<path d="M8.5 8.5a3.6 3.6 0 1 1 5.4 3.1c-1.2.7-1.9 1.4-1.9 3"/><circle cx="12" cy="18.6" r="1" fill="currentColor"/>'),
  ring: svg('<circle cx="12" cy="12" r="7.5"/>'),
  lock: svg('<rect x="5.5" y="11" width="13" height="9" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>', 14),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5.5l3.5 2"/>'),
  wind: svg('<path d="M3 9h10a3 3 0 1 0-3-3"/><path d="M3 14h15a3 3 0 1 1-3 3"/>'),
  flag: svg('<path d="M5 21V4"/><path d="M5 4l13 4-13 5"/>'),
  pin: svg('<path d="M12 21.5C6.5 15 5.5 12.5 5.5 9.5a6.5 6.5 0 0 1 13 0c0 3-1 5.5-6.5 12Z"/><circle cx="12" cy="9.5" r="2.2"/>'),
  radio: svg('<rect x="7" y="8" width="10" height="13" rx="2"/><path d="M10 8V3"/><path d="M10 12h4M10 16h4"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  minus: svg('<path d="M5 12h14"/>'),
  arrow: svg('<path d="M12 20V5"/><path d="M5.5 11.5 12 5l6.5 6.5"/>'),
  fit: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><path d="M7.5 16.5 11 10l2.2 3.4 1.5-1.9 2.8 5Z" fill="currentColor" stroke-width="1"/>'),
  'chevron-down': svg('<path d="M5.5 9 12 15.5 18.5 9"/>'),
  'chevron-up': svg('<path d="M5.5 15 12 8.5 18.5 15"/>'),
  tools: svg('<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>'),
  stop: svg('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>'),
  info: svg('<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6"/><path d="M12 7.2v.3"/>'),
  camera: svg('<path d="M4.5 7.5h3L9 5h6l1.5 2.5h3a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V9a1.5 1.5 0 0 1 1.5-1.5Z"/><circle cx="12" cy="13" r="3.6"/>'),
  sound: svg('<path d="M4 9.5v5h4l5 4v-13l-5 4Z"/><path d="M16.5 9a4.5 4.5 0 0 1 0 6"/>'),
} as const;

export type IconName = keyof typeof ICON;
