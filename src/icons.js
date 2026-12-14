// Inline SVG icons (24x24, currentColor), so controls look the same everywhere, unlike emoji.
const svg = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">${body}</svg>`;
const line = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const speaker = '<path d="M3.5 9.5h3.8L12 5.5v13l-4.7-4H3.5z"/>';

export const ICONS = {
  play: svg('<path d="M8 5.5v13l10.5-6.5z"/>'),
  pause: svg('<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>'),
  volume: svg(speaker + `<path ${line} d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>`),
  muted: svg(speaker + `<path ${line} d="M16 9.5l5 5M21 9.5l-5 5"/>`),
  fullscreen: svg(`<path ${line} d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>`),
  exitFullscreen: svg(`<path ${line} d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>`),
  recenter: svg(`<circle ${line} cx="12" cy="12" r="6"/><path ${line} d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/>`),
  explore: svg(`<path ${line} d="M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4zM12 12l8-4.6M12 12v9.2M12 12L4 7.4"/>`),
};
