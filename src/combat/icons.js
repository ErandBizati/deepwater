// One small drawing per weapon for menus and the weapon wheel: 24 x 24, outline style like the other tool icons. Own shapes. No imports.
const p = (...d) => d.map(x => `<path d="${x}"/>`).join('');
export const ICONS = {
  pistol: p('M4 7h15v4h-8l-1 2H9l-1 6H4l1.5-8H4z', 'M16 7V5.8'),
  smg: p('M3 8h11v4H3z', 'M14 10h5', 'M8 12v8h3v-8', 'M4 12l-1 5h2.5l1-5', 'M3 9L1 8'),
  carbine: p('M1 9l4 .5V9h10v3.5H8L7 16H5l.5-3.5L1 14z', 'M15 10.5h8', 'M10 12.5l.6 5h2.4l-.4-5', 'M8 9V6.5h4V9'),
  rifle: p('M1 10l5-1h9v3H8l-1 4H5l.5-3.5L1 14z', 'M15 10h8M15 12h4', 'M10 12c0 3 1 5 3 7l2-1.5c-1.500-1.500-2-3-2-5.500', 'M21 10V8'),
  shotgun: p('M1 11l6-2h15', 'M7 11.500h15', 'M1 11v4l6-2.500', 'M12 11.500h5V14h-5z', 'M7 9v3.500'),
  sniper: p('M1 12l5-1h7v2.500H7L6 16H4.500L5 14l-4 1z', 'M13 12h10', 'M6 7.500h7M6 6.500v2M13 6v3', 'M8 7.500V11M11 7.500V11', 'M16 12l-2 6M16 12l2 6'),
  lmg: p('M1 9h13v4H1z', 'M14 10.500h9', 'M6 13h6v6H6z', 'M8 13v6M10 13v6', 'M18 10.500l-2 7M18 10.500l2 7', 'M5 9V6.500h4V9'),
  minigun: p('M2 8h7v8H2z', 'M9 9h13M9 12h13M9 15h13', 'M13 8v8M19 8v8', 'M4 8V5h5'),
  rpg: p('M2 10h13v4H2z', 'M15 10.500L18 8l5 4-5 4-3-2.500', 'M2 10L.8 8.500M2 14L.8 15.500', 'M7 14v5M11 14v4'),
  launcher: p('M10 9h12v3.500H10z', 'M5 7.500h5V15H5z', 'M5 10h5M5 12.500h5', 'M5 11l-4 1v4l4-2.500', 'M9 15l-1 4'),
  harpoon: p('M1 14l5-3h9v3H8l-2 4H4l1-3.500z', 'M9 9h13', 'M23 9l-4-2.500M23 9l-4 2.500', 'M12 11V9'),
  flare: p('M3 13h9v4H9l-1.500 4H4.500L5 17H3z', 'M12 15h2', 'M19 3v3M19 10v3M14 8h3M21 8h2.500M15.500 4.500l2 2M22.500 4.500l-2 2'),
  flintlock: p('M22 8H10c-3 0-4 2-5 5l-2 5 3 1 2.500-5H12l2-3h8z', 'M10 8L8 5M8 5l3-1', 'M10 14c0 1.500 2 1.500 2 0'),
  cutlass: p('M7 16C13 14 18 9 21 3c1 7-4 13-12 15z', 'M5 14l5 5', 'M7 17l-4 4', 'M4 15c-2 2 0 6 5 5'),
  grenade: p('M12 9a6 6 0 1 0 .01 0z', 'M10 9V6h4v3', 'M14 6h3l2 5', 'M6 15h12M12 9v12'),
  molotov: p('M9 10l1-3V5h4v2l1 3v11H9z', 'M9 14h6', 'M12 5c-3-2 0-3 0-4.500 2 1 2.500 3 0 4.500'),
  sticky: p('M5 11h14v6H5z', 'M8 11V8h8v3', 'M7 17v3M12 17v3M17 17v3', 'M12 8V5M12 5h4', 'M9 14h2'),
};
