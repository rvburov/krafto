const paths = {
  logo: 'M12 12c-2-2.7-3.3-4-5.5-4a4 4 0 0 0 0 8c2.2 0 3.5-1.3 5.5-4s3.3-4 5.5-4a4 4 0 0 1 0 8c-2.2 0-3.5-1.3-5.5-4z',
  chats: 'M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.6-3.1a7.5 7.5 0 1 1 13.4-4.4z',
  agents: 'M4 5h16v14H4zM7.5 9.5 10 12l-2.5 2.5M12.5 15h4',
  connections: 'M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5',
  files: 'M4 19a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1z',
  plus: 'M12 5v14M5 12h14',
  left: 'M19 12H5M11 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  send: 'M12 19V5M6 11l6-6 6 6',
  edit: 'm15.5 5.5 3 3M5 19l3.5-.5L20 7l-3-3L5.5 15.5z',
  close: 'M6 6l12 12M18 6 6 18',
  local: 'M5 6a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v9H5zM3 18h18',
  ssh: 'M5 4h14a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5zM5 14h14a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-4zM7 7h.01M7 17h.01',
  external: 'M14 4h6v6m0-6-9 9m7 0v6H5V6h6',
  install: 'M12 4v11m-4-4 4 4 4-4M5 17v3h14v-3',
  warning: 'M12 8v5m0 3h.01M12 3l10 17H2z'
} as const;

export type Glyph = keyof typeof paths;

export function icon(name: Glyph) {
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${paths[name]}"/></svg>`;
}
