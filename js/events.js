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
    layout: '2026-12-16-5',   // change this when the layout changes: older saved designs are then replaced by the new one
    name: 'English Garden wedding',
    blurb: '63 × 18 m · couple’s table in the middle · parents’ round tables · one long table each side · 136 guest seats · a tunnel of flower arches · food and drinks · standing area · photo corner',
    hall: { length: 63, width: 18 },   // the real hall (the ceiling height you set is kept)
    style: 'garden',          // stone arches instead of the gold pelamin, ivory aisle
    carpet: '#b8a283',        // champagne
    curtain: '#d2dec6',       // soft sage backdrop
    mood: 'ceremony',
    build: englishGarden
  }
];

// The palette: ivory, champagne gold and sage, with blush flowers and a touch of lilac
const SAGE = '#66765a', IVORY = '#f3ecdf', BLUSH = '#e8aeab', SOFT_SAGE = '#a9b598';

/**
 * Where each zone of the English Garden layout sits. Shared with app.js so the
 * quick views, floor-plan names and tours always point at the right spot.
 */
export function gardenPlan(hall) {
  const W = hall.width, L = hall.length, SL = hall.stageLength;
  const half = Math.min(hall.aisleWidth, W * 0.28) / 2;   // half the aisle width
  const z0 = SL + hall.stairDepth;                         // first floor row after the stage stairs
  const wall = W / 2;
  const TABLE = 4.08;                                      // a 4.0 m feast table plus the cloth overhang
  const coupleZ = z0 + 4.6;                                // well clear of the stairs: guests walk round both sides to the stage
  const frontZ = coupleZ + 2.4 + TABLE / 2;                // first table of the front part (3 tables, 30 seats)
  const frontEnd = frontZ + 2.5 * TABLE;
  const backZ = frontEnd + 2.2 + TABLE / 2;                // back part (3 tables, 30 seats) after a walk-through gap
  const dineEnd = backZ + 2.5 * TABLE;
  return {
    W, L, SL, z0, half, wall, TABLE, coupleZ, frontZ, frontEnd, backZ, dineEnd,
    bedX: half + 0.3,                                      // flower beds lining the aisle
    side: (half + 0.5 + wall - 1.0) / 2,                   // one row, centred between the flowers and the food
    parentZ: coupleZ, parentX: 5.7,                                          // parents' round tables, level with the couple
    gapZ: frontEnd + 1.1,
    // Seven flower arches over the walkway beside the dining tables only, evenly spaced (3.84 m), up to the couple.
    // None from the standing tables to the entrance, and none in the walk-through gap.
    arches: Array.from({ length: 7 }, (_, i) => dineEnd + 0.45 - (i / 6) * (dineEnd + 0.45 - (frontEnd - 2 * TABLE))),
    food: [z0 + 12.8, z0 + 21.4],                          // buffets (clear of the side exits and pillars)
    drinks: [z0 + 15.9, z0 + 24.8],
    standFrom: dineEnd + 1.6, standTo: dineEnd + 5.2,      // standing tables
    cartZ: dineEnd + 0.6, standBarZ: dineEnd + 3.0,
    boothZ: L - 10.2, ootdZ: L - 4.85, checkZ: L - 5.2,     // back left
    photoZ: L - 9.3, swingZ: L - 4.7, openZ: L - 9.2,   // back right
    bookZ: L - 7.1, phoneZ: L - 5.6,
    gateZ: L - 2.6
  };
}

/**
 * English Garden layout, from the stage to the doors:
 *
 *   Stage        : three stone arches, bridal sofa, cake; flowers tumble down the stairs
 *   Centre front : bride & groom table (no backdrop) with a wide path round both sides to the stairs,
 *                  and a round table for each set of parents beside it
 *   Right / left : family / friends. One long table each side in two parts (30 + 30 seats),
 *                  with buffets and drinks bars along the wall
 *   Aisle        : flower beds only as far as the dining tables, and flower arches over the walkway beside them
 *   Middle       : standing tables both sides on an open floor, sweet carts and drinks, festoon lights
 *   Back         : photobooth, OOTD spot, hedge wall, swing, phone and polaroid guest books
 *   Corners      : a large portable air cooler in each corner
 */
function englishGarden(hall) {
  const P = gardenPlan(hall);
  const { L, SL, z0, half, wall, side, TABLE } = P;
  const items = [];
  const put = (id, x, z, r = 0, s = 1, t) => items.push({ id, x, z, r, s, ...(t ? { t } : {}) });
  const pair = (id, x, z, r = 0, s = 1, t) => { put(id, -x, z, -r, s, t); put(id, x, z, r, s, t); };

  // ---- Air coolers in the four corners, angled into the hall ----
  const acX = wall - 0.8;
  pair('aircon', acX, 0.9, -Math.PI / 4);
  pair('aircon', acX, L - 0.9, -Math.PI * 0.75);

  // ---- Stage ----
  const archZ = Math.min(2.3, SL * 0.25);
  // the big centre arch is 3.9 m × scale: keep it 40 cm under the ceiling
  const bigArch = Math.max(1, Math.min(1.35, ((hall.height || 8) - (hall.stageHeight || 1.2) - 0.4) / 3.9));
  put('stoneArch', 0, archZ, 0, bigArch, BLUSH);
  pair('stoneArch', Math.min(4.6, wall - 1.8), archZ - 0.15, 0, 1, BLUSH);
  put('bridalSofa', 0, archZ + 2.0);
  pair('hydrangea', 1.9, archZ + 2.3);
  for (const x of [half + 1.25, half + 2.85, half + 4.45]) if (x < wall - 2.6) pair('hydrangea', x, SL - 0.6);
  put('cake', -Math.min(5.6, wall - 3.4), SL * 0.6, 0, 1, BLUSH);
  pair('floralCloud', Math.min(4.6, wall - 1.8), archZ + 1.4, 0, 1, BLUSH);

  // flowers on the floor along the stage front, between the centre and side stairs
  pair('aisleBed', half + 2.75, SL + 0.36, 0, 1, BLUSH);

  // ---- Stairs: flowers tumble down both sides, pedestals at the top and the bottom ----
  pair('stairFlowers', half + 0.42, SL + hall.stairDepth / 2, 0, 1, BLUSH);
  pair('gardenUrn', half + 0.35, SL - 0.45, 0, 1, BLUSH);
  pair('gardenUrn', half + 1.15, z0 + 0.1, 0, 1, BLUSH);

  // ---- Bride & groom: in the middle, facing their guests, stage in full view behind ----
  put('coupleTable', 0, P.coupleZ, 0, 1, IVORY);
  put('aisleBed', 0, P.coupleZ + 0.95, 0, 0.75, BLUSH);
  pair('hydrangea', 1.75, P.coupleZ + 0.35);

  // ---- Parents: a round table for eight on each side, level with the couple ----
  if (P.parentX < wall - 2) pair('parentTable', P.parentX, P.coupleZ, 0, 1, IVORY);

  if (P.parentX < wall - 2) pair('floralCloud', P.parentX, P.coupleZ, 0, 1, BLUSH);

  // ---- Family (right) and friends (left): one long table each side, in two parts ----
  for (const [first, n] of [[P.frontZ, 3], [P.backZ, 3]]) for (let i = 0; i < n; i++) {
    const z = first + i * TABLE;
    pair('gardenTable', side, z, Math.PI / 2, 1, SAGE);
    pair('aisleBed', P.bedX, z, Math.PI / 2, 1, BLUSH);     // flowers on the floor stop with the tables
    if (i < n - 1) pair('floralCloud', side, z + TABLE / 2, 0, 1, BLUSH);
  }
  pair('gardenUrn', side, P.gapZ, 0, 1, BLUSH);
  for (const z of P.arches) put('flowerGate', 0, z, 0, 1, BLUSH);
  // flowers join the arches along the top; the sides stay open so guests can see across
  for (let i = 1; i < P.arches.length; i++) put('flowerRoof', 0, (P.arches[i - 1] + P.arches[i]) / 2, 0, 1, BLUSH);

  // ---- Food and drinks along the walls beside the dining tables ----
  for (const z of P.food) pair('buffet', wall - 0.85, z, -Math.PI / 2, 1, IVORY);
  for (const z of P.drinks) pair('gardenBar', wall - 0.8, z, -Math.PI / 2, 1, IVORY);

  // pedestals fill the corners between the food tables
  for (const z of [P.coupleZ + 2.4, P.food[0] + 5.9, P.drinks[1] + 2.4]) pair('gardenUrn', wall - 0.75, z, 0, 1, BLUSH);

  // ---- Side walls: flower-topped curtains behind the parents, food and drinks (clear of pillars and exits) ----
  for (const z of [P.parentZ - 1.7, P.parentZ + 1.5, ...P.food, ...P.drinks, P.standBarZ - 1.1]) pair('wallDrape', wall - 0.22, z, -Math.PI / 2, 1, SOFT_SAGE);

  // ---- Lights across the dining area, flowers over the open floor ----
  for (const z of [P.frontZ + TABLE, P.backZ + TABLE]) put('festoon', 0, z);
  for (const z of [P.standFrom + 1.8, P.openZ]) pair('floralCloud', 4.4, z, 0, 1, BLUSH);

  // ---- Standing area: open floor, no flowers underfoot; just drinks and snacks at the walls ----
  // Loosely scattered, 14 in all: [across, metres after the first row]
  for (const [x, dz] of [[-2.5, 0.1], [-4.3, 0], [-6.2, 0], [-3.35, 1.8], [-5.25, 1.8], [-2.53, 3.5],
    [2.4, 0], [4.3, 0], [6.2, 0], [3.42, 1.88], [5.55, 1.8], [2.4, 3.6], [4.65, 3.77], [3.53, 5.44]]) {
    if (Math.abs(x) < wall - 2) put('cocktail', x, P.standFrom + dz, 0, 1, IVORY);
  }
  pair('snackCart', wall - 0.85, P.cartZ, -Math.PI / 2, 1, SOFT_SAGE);
  pair('gardenBar', wall - 0.8, P.standBarZ, -Math.PI / 2, 1, IVORY);
  put('festoon', 0, (P.standFrom + P.standTo) / 2);

  // ---- Back: photos, guest books and a place to sit ----
  put('festoon', 0, L - 8.4);
  put('photoBooth', -wall + 1.15, P.boothZ, Math.PI / 2, 1, BLUSH);
  put('ootd', -wall + 0.5, P.ootdZ, Math.PI / 2, 1, '#e9e3d3');
  put('polaroidBook', -3.4, P.bookZ, 0);
  put('checkIn', -4.1, P.checkZ + 1.1, 0, 1, BLUSH);
  put('hedgeWall', wall - 0.5, P.photoZ, -Math.PI / 2);
  put('floralSwing', wall - 0.7, P.swingZ, -Math.PI / 2, 1, BLUSH);
  put('phoneBook', 4.3, P.phoneZ, 0);

  // ---- Entrance: pedestals and the welcome sign, the doorway itself stays open ----
  pair('gardenUrn', half + 1.3, P.gateZ, 0, 1, BLUSH);
  put('welcome', half + 2.5, P.gateZ - 0.4, 0, 1, IVORY);

  // ---- Soft uplights wherever the wall is free ----
  const exits = L > 50 ? [Math.round(L * 0.35), Math.round(L * 0.68)] : [Math.round(L * 0.55)];
  const taken = (x, z) => items.some(it => it.id !== 'wallDrape' && Math.abs(it.x - x) < 1.6 && Math.abs(it.z - z) < 2) || exits.some(e => Math.abs(e - z) < 1.4);
  for (let z = z0 + 1.2; z <= L - 4; z += 2.1) if (!taken(wall - 0.6, z) && !taken(-wall + 0.6, z)) pair('uplight', wall - 0.6, z, 0, 1, '#ffdcae');

  // Drop anything that would fall outside a smaller hall
  return items.filter(it => it.z > 0.4 && it.z < L - 0.5 && Math.abs(it.x) < wall - 0.2);
}
