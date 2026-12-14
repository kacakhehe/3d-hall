// =============================================================================
// 3D Hall — Ready-made events
// -----------------------------------------------------------------------------
// One tap lays out a complete, styled event. Positions are worked out from the
// current hall size, so the plan still fits if the hall is resized.
// Coordinates: x = across the hall (left is −x when you face the stage),
//              z = from the stage (0) to the entrance (hall length).
// Every piece faces +Z (towards the entrance) unless turned with r (radians).
// =============================================================================

const TURN_LEFT = Math.PI / 2;    // faces +X
const TURN_RIGHT = -Math.PI / 2;  // faces −X
const TURN_BACK = Math.PI;        // faces the stage

export const EVENTS = [
  {
    id: 'englishGarden',
    link: 'garden',           // direct link: …/3d-hall/?event=garden
    name: 'English Garden wedding',
    blurb: 'Family feast for 50 · bride & groom table · mingle bar · photo corner',
    style: 'garden',          // stone arches instead of the gold pelamin, chocolate aisle
    carpet: '#8a98a8',        // soft mist blue
    curtain: '#3e5a43',       // deep forest-green backdrop
    mood: 'ceremony',
    build: englishGarden
  }
];

/**
 * English Garden layout (designed for the default 100 × 20 m hall)
 *   Stage   : three cream stone arches, bridal sofa, hydrangeas, lamp posts
 *   Aisle   : flower urns and hydrangea beds, lamp posts guiding the way
 *   Left    : one long family feast table for 50 + cake table
 *   Right   : bride & groom table → standing mingle tables & bar → photo corner & lounge
 *   Back    : lamp-lit walkway, stone-arch entrance gateway and welcome sign
 */
function englishGarden(hall) {
  const { width: W, length: L, stageLength: SL, stairDepth: SD, aisleWidth } = hall;
  const half = Math.min(aisleWidth, W * 0.28) / 2;     // half the aisle width
  const z0 = SL + SD;                                   // first floor row after the stairs
  const side = half + (W / 2 - half) * 0.52;            // centre line of each side zone
  const wall = W / 2;
  const items = [];
  const put = (id, x, z, r = 0, s = 1, t) => items.push({ id, x, z, r, s, ...(t ? { t } : {}) });
  const pair = (id, x, z, r = 0, s = 1) => { put(id, -x, z, r, s); put(id, x, z, r, s); };

  // ---- Stage ----
  const archZ = Math.min(2.3, SL * 0.25);
  put('stoneArch', 0, archZ, 0, 1.35);
  pair('stoneArch', Math.min(4.6, wall - 1.8), archZ - 0.15);
  put('bridalSofa', 0, archZ + 2.0);
  pair('hydrangea', 1.9, archZ + 2.3);
  pair('hydrangea', Math.min(3.4, wall - 1), archZ + 1.25);
  pair('lampPost', Math.min(6.9, wall - 0.8), archZ + 0.8);
  pair('gardenUrn', half + 0.5, SL - 0.55);
  pair('hydrangea', Math.min(5.2, wall - 1), SL - 0.7);
  if (wall > 9) pair('hydrangea', 7.8, SL - 0.7);

  // ---- Aisle: urns and hydrangeas, lamp posts at each end ----
  for (const dz of [3, 10, 17, 24]) pair('gardenUrn', half + 0.55, z0 + dz);
  for (const dz of [6.5, 13.5, 20.5]) pair('hydrangea', half + 0.75, z0 + dz);
  pair('lampPost', half + 0.6, z0 + 0.9);
  pair('lampPost', half + 0.6, z0 + 27.5);

  // ---- Left: family feast (5 tables × 10 = 50 seats in one long row) ----
  for (let i = 0; i < 5; i++) put('gardenTable', -side, z0 + 4 + i * 3, TURN_LEFT);
  put('hydrangea', -side, z0 + 1.6);
  put('hydrangea', -side, z0 + 18.4);
  put('lantern_chandelier_01', -side, z0 + 7);
  put('lantern_chandelier_01', -side, z0 + 13);
  // cake table, framed by candelabras
  put('cake', -side, z0 + 22.5, TURN_LEFT);
  put('candelabra', -side, z0 + 21.3);
  put('candelabra', -side, z0 + 23.7);

  // ---- Right 1: bride & groom table (makan beradab), facing the aisle ----
  put('coupleTable', side, z0 + 4.5, TURN_RIGHT);
  put('stoneArch', side + 2.0, z0 + 4.5, TURN_RIGHT);
  put('gardenUrn', side + 0.6, z0 + 2.2);
  put('gardenUrn', side + 0.6, z0 + 6.8);

  // ---- Right 2: standing mingle tables + drinks bar for friends ----
  const mingle = [[-1.4, 12], [1.4, 12], [0, 14.5], [-1.4, 17], [1.4, 17], [0, 19.5], [-1.4, 22], [1.4, 22]];
  for (const [dx, dz] of mingle) put('cocktail', side + dx, z0 + dz, 0, 1, '#b7c7a3');
  put('gardenBar', wall - 0.55, z0 + 17, TURN_RIGHT);
  put('lantern_chandelier_01', side, z0 + 14.5);
  put('lantern_chandelier_01', side, z0 + 19.5);

  // ---- Right 3: minimalist photo corner + lounge to hang out ----
  put('hedgeWall', wall - 0.45, z0 + 31, TURN_RIGHT);
  put('hydrangea', wall - 1.05, z0 + 29.1);
  put('hydrangea', wall - 1.05, z0 + 32.9);
  put('floralSwing', wall - 0.7, z0 + 37.5, TURN_RIGHT);
  const lx = side - 0.8, lz = z0 + 34;
  put('rug', lx, lz);
  put('Sofa_01', lx, lz + 1.6, TURN_BACK);
  put('ArmChair_01', lx - 1.5, lz - 0.2, TURN_LEFT);
  put('ArmChair_01', lx + 1.5, lz - 0.2, TURN_RIGHT);
  put('coffee_table_round_01', lx, lz - 0.1);
  put('lampPost', side, z0 + 40.5);

  // ---- Walkway from the entrance: lamp posts, arch gateway, welcome sign ----
  for (let z = z0 + 44; z < L - 14; z += 12) pair('lampPost', half + 0.6, z);
  put('stoneArch', 0, L - 7, TURN_BACK, 1.35);   // flowers face the hall: the couple's walk-in moment
  pair('hydrangea', 2.75, L - 6.6);
  put('welcome', half + 1.4, L - 10);
  pair('lampPost', half + 1.4, L - 4);

  // Drop anything that would fall outside a smaller hall
  return items.filter(it => it.z > 0.4 && it.z < L - 0.5 && Math.abs(it.x) < wall - 0.2);
}
