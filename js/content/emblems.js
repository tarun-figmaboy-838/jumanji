// =====================================================================
// EMBLEMS - the eight seal emblems (original vector art, 24 x 24 viewBox, stroked).
// Used by the HUD (SVG), the 3D seal medallions (canvas Path2D) and the finale ring.
// =====================================================================
export const EMBLEMS = [
  // 1 Split Stone: three equal bars meeting as a triangle
  'M12 4.2 L20 18 M20 18 H4 M4 18 L12 4.2 M12 9.6 V13.4',
  // 2 Root Court: unwinding roots
  'M12 3.5 C12 9 6.5 10 6.5 15 C6.5 18 9 20.5 12 20.5 C15 20.5 17.5 18 17.5 15 C17.5 10 12 9 12 3.5 M12 8.5 V20.5 M8.5 13 C10 14 10.5 15.5 10 17.5',
  // 3 Sky Bridge: arch over a gap with a right-angle mark
  'M3 17 H21 M5 17 V12.5 M19 17 V12.5 M5 12.5 Q12 4.5 19 12.5 M9 17 V10.4 M15 17 V10.4 M12 17 V9.2',
  // 4 Wind Gallery: two mirrored wings
  'M12 19 V8 M12 9 C8.5 4.5 4.5 6 3 9.5 C6.5 9.3 9 11 12 13.5 M12 9 C15.5 4.5 19.5 6 21 9.5 C17.5 9.3 15 11 12 13.5',
  // 5 Sun Wheel: wheel with three rim sections
  'M12 7 A5 5 0 1 1 11.99 7 M12 2.6 V4.8 M12 19.2 V21.4 M2.6 12 H4.8 M19.2 12 H21.4 M5.4 5.4 L6.9 6.9 M17.1 17.1 L18.6 18.6 M5.4 18.6 L6.9 17.1 M17.1 6.9 L18.6 5.4',
  // 6 Lotus Vault: lotus petals over water
  'M12 18.5 C8.6 15 8.6 10 12 5.2 C15.4 10 15.4 15 12 18.5 Z M12 18.5 C7.4 17.8 4.4 14.4 4.2 10.4 C7.4 11.2 9.6 13.6 12 18.5 M12 18.5 C16.6 17.8 19.6 14.4 19.8 10.4 C16.6 11.2 14.4 13.6 12 18.5 M5 21 H19',
  // 7 River Steps: steps with flowing water
  'M3 20.5 H8 V16.5 H13 V12.5 H18 V8.5 H21 M3.4 9 C5 7.8 6.4 10.2 8 9 C9.6 7.8 11 10.2 12.6 9 M3.4 13 C5 11.8 6.4 14.2 8 13',
  // 8 Dawn Sanctuary: rising sun inside three rings
  'M3 17 H21 M6 17 A6 6 0 0 1 18 17 M9 17 A3 3 0 0 1 15 17 M12 4.6 V7.2 M5.4 8.4 L7.2 10.2 M18.6 8.4 L16.8 10.2 M8 20.4 H16',
];

/** each gate god's gem colour (the gem of THEME in js/world/gate.js): the enamel inlaid in the symbol coins */
export const EMBLEM_GEMS = ['#2f9be8', '#e9a21b', '#336ee6', '#de7a28', '#4b3fd9', '#f2b81c', '#2bb6df', '#9449e0'];
