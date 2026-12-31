/* Ícones em traço, todos na mesma grade de 24×24. */
const PATHS = {
  home: '<path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.5V20h12V9.5"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17v3"/><rect x="4" y="8" width="16.5" height="12" rx="2.5"/><path d="M16 14h.01"/>',
  chart: '<path d="M5 20v-7M12 20V5M19 20v-10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.500l4.5 4.500L19 7.5"/>',
  left: '<path d="M15 6l-6 6 6 6"/>',
  right: '<path d="M9 6l6 6-6 6"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  eyeOff:
    '<path d="M4 4l16 16M9.9 5.700A9.5 9.5 0 0 1 12 5.500c6 0 9.5 6.5 9.5 6.500a17 17 0 0 1-3 3.700M6.3 7.300A16.5 16.5 0 0 0 2.5 12S6 18.5 12 18.500a9 9 0 0 0 4-.9"/>',
  person: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20.500c1.2-3.8 4-5.6 7.5-5.600s6.3 1.8 7.5 5.6"/>',
  down: '<path d="M12 4v13M6 11l6 6 6-6"/><path d="M5 20.500h14"/>',
  up: '<path d="M12 20.500v-13M6 13l6-6 6 6"/><path d="M5 4h14"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.500h4"/>',
  swap: '<path d="M4 8h14l-3.5-3.500M20 16H6l3.5 3.5"/>',
  bank: '<path d="M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18"/>',
  card: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6 15h4"/>',
  cart: '<path d="M4 5h2l2 10h10l2-7H7"/><circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>',
  debt: '<path d="M6 3.500h12v17l-3-2-3 2-3-2-3 2z"/><path d="M9.5 8.500h5M9.5 12.500h5"/>',
  goal: '<path d="M6 21V4M6 5h11.500l-2.5 3.5 2.5 3.500H6"/>',
  face: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9.500v1M15 9.500v1M12 9.500v3.500h-1M9.5 15.500c1.4 1.2 3.6 1.2 5 0"/>',
  finger:
    '<path d="M6.5 18.500A9 9 0 0 1 5 13a7 7 0 0 1 12.5-4.300M19 12.500c0 2.5-.4 4.6-1.2 6.5"/><path d="M8.6 20.500A11 11 0 0 1 8 13a4 4 0 0 1 8 0c0 1.2-.1 2.4-.3 3.500M12 13c0 3-.5 5.7-1.5 8M14.6 19.800c.3-.9.5-1.9.6-2.9"/>',
};
export const icon = name => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;
export const LOGO =
  '<svg viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" rx="26" fill="var(--logo-bg)"/><circle cx="50" cy="61" r="20" fill="none" stroke="var(--logo-o)" stroke-width="10"/><path d="M32 32 50 16l18 16" fill="none" stroke="var(--sun)" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>';
