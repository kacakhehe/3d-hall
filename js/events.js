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
    blurb: '63 × 18 m hall · couple’s table facing the family feast · friends’ feast · flower-filled aisle · OOTD spots · standing tables · photobooth · check-in',
    hall: { length: 63, width: 18 },   // the real hall (the ceiling height you set is kept)
    style: 'garden',          // stone arches instead of the gold pelamin, chocolate aisle
    carpet: '#8a98a8',        // soft mist blue
    curtain: '#3e5a43',       // deep forest-green backdrop
    mood: 'ceremony',
    build: englishGarden
  }
];

/**
 * Where each zone of the English Garden layout sits. Shared with app.js so the
 * quick views always point at the right spot.
 */
export function gardenPlan(hall) {
  const W = hall.width, L = hall.length, SL = hall.stageLength;
  const half = Math.min(hall.aisleWidth, W * 0.28) / 2;   // half the aisle width
  const z0 = SL + hall.stairDepth;                         // first floor row after the stage stairs
  const wall = W / 2;
  const bedX = half + 0.3;                                 // flower beds lining the aisle (0.4 m wide)
  // A feast row is 2.04 m wide with its chairs. Keep ~0.9 m to walk beside the flower beds
  // and ~1.1 m between the two rows.
  const inner = bedX + 0.2 + 0.9 + 1.02;
  const outer = Math.min(wall - 1.85, inner + 3.2);
  const TABLE = 4.08;                                      // a 4.0 m feast table plus the cloth overhang
  const feastZ = z0 + 5.8;                                 // centre of the first family table
  const friendsZ = feastZ + 3 * TABLE + 2.4;               // friends start after a flower divider
  return {
    W, L, SL, z0, half, wall, bedX, inner, outer, mid: (inner + outer) / 2, TABLE,
    coupleZ: z0 + 1.8,          // bride & groom table, right after the stage
    feastZ, friendsZ, friendsTables: L >= 66 ? 3 : 2,
    dividerZ: feastZ + 2.5 * TABLE + 1.2,
    ootdZ: z0 + 4.0,            // OOTD spot, front right
    standFrom: z0 + 9.5, standTo: z0 + 21.5,   // standing tables, front right → middle
    barZ: z0 + 15.5,
    cakeZ: z0 + 25.5,
    tunnelFrom: z0 + 20,        // flower tunnel along the aisle
    wishZ: L - 20, boothZ: L - 13, checkZ: L - 7,      // back left: activities, photobooth, check-in
    photoZ: L - 21, loungeZ: L - 14.5, swingZ: L - 13, ootd2Z: L - 7.5, // back right
    gateZ: L - 4.5
  };
}

/**
 * English Garden layout — organised in clear zones, "full but minimalist":
 *
 *   Stage        : three stone arches, bridal sofa, piano, flower clouds
 *   Front left   : bride & groom table near the stage, looking down the family feast
 *   Left         : family feast — 2 face-to-face rows of 3 tables (60 seats), a flower divider,
 *                  then the friends' feast — 2 more rows (2 tables each, 40 seats; 3 each in a 66 m+ hall)
 *   Front right  : OOTD spot (podium, mirror, neon) then standing tables to the middle, drinks bar
 *   Back left    : wishing tree & polaroid wall · photobooth · guest check-in by the doors
 *   Back right   : hedge photo wall · floral swing · second OOTD spot · welcome sign
 *   Aisle        : flower beds line the floor from the stage to the gateway, flower pedestals
 *                  at the front, then the flower tunnel to the entrance arch
 *   Corners      : a large portable air cooler in each corner, with 2.5 m kept clear around it
 */
function englishGarden(hall) {
  const P = gardenPlan(hall);
  const { L, SL, z0, half, wall, inner, outer, mid } = P;
  const items = [];
  const put = (id, x, z, r = 0, s = 1, t) => items.push({ id, x, z, r, s, ...(t ? { t } : {}) });
  const pair = (id, x, z, r = 0, s = 1, t) => { put(id, -x, z, -r, s, t); put(id, x, z, r, s, t); };

  // ---- Air coolers in the four corners (stage corners and entrance corners), angled into the hall ----
  const acX = wall - 0.8;
  put('aircon', -acX, 0.9, Math.PI / 4); put('aircon', acX, 0.9, -Math.PI / 4);
  put('aircon', -acX, L - 0.9, Math.PI * 0.75); put('aircon', acX, L - 0.9, -Math.PI * 0.75);

  // ---- Stage ----
  const archZ = Math.min(2.3, SL * 0.25);
  // the big centre arch is 3.9 m × scale: keep it 40 cm under the ceiling
  const bigArch = Math.max(1, Math.min(1.35, ((hall.height || 8) - (hall.stageHeight || 1.2) - 0.4) / 3.9));
  put('stoneArch', 0, archZ, 0, bigArch);
  pair('stoneArch', Math.min(4.6, wall - 1.8), archZ - 0.15);
  put('bridalSofa', 0, archZ + 2.0);
  pair('hydrangea', 1.9, archZ + 2.3);
  pair('lampPost', Math.min(6.9, wall - 0.8), archZ + 0.8);
  for (const x of [half + 1.25, half + 2.85, half + 4.45]) if (x < wall - 2.6) pair('hydrangea', x, SL - 0.6);
  pair('gardenUrn', half + 0.35, SL - 0.45);
  put('piano', Math.min(8.8, wall - 3.2), SL * 0.62, -0.6);
  put('floralCloud', 0, archZ + 2.6);
  pair('floralCloud', Math.min(4.6, wall - 1.8), archZ + 1.4);

  // ---- Aisle: the floor is lined with flower beds from the stage to the gateway, flower
  // pedestals rise out of them at the front, then the flower tunnel takes over ----
  pair('lampPost', half + 0.5, z0 + 0.4);
  for (let z = z0 + 2.6; z <= P.gateZ - 3.4; z += 4.0) pair('aisleBed', P.bedX, z, Math.PI / 2);
  for (const dz of [2.6, 8.6, 14.6]) pair('gardenUrn', P.bedX, z0 + dz);
  for (let z = P.tunnelFrom; z <= L - 10; z += 5) put('aisleArch', 0, z);

  // ---- Front left: bride & groom, looking straight down between the family rows ----
  put('coupleTable', -mid, P.coupleZ);
  put('stoneArch', -mid, z0 + 0.15);
  put('gardenUrn', -mid - 2.0, z0 + 1.5);
  put('gardenUrn', -mid + 2.0, z0 + 1.5);

  // ---- Left: family feast, then (after a flower divider) the friends' feast ----
  // Each row is three tables end to end, guests facing each other across the table.
  const TABLE = P.TABLE;
  for (const [start, n] of [[P.feastZ, 3], [P.friendsZ, P.friendsTables]]) for (const x of [inner, outer]) {
    for (let i = 0; i < n; i++) put('gardenTable', -x, start + i * TABLE, Math.PI / 2);
    for (let i = 0; i < n - 1; i++) put('floralCloud', -x, start + TABLE * (i + 0.5));
  }
  // flower divider between family and friends
  put('gardenUrn', -inner, P.dividerZ);
  put('gardenUrn', -outer, P.dividerZ);
  put('hydrangea', -mid, P.dividerZ);
  put('hydrangea', -(outer + 1.6), P.dividerZ);
  // end of the friends' rows
  put('hydrangea', -inner, P.friendsZ + (P.friendsTables - 0.5) * TABLE + 1.0);
  put('hydrangea', -outer, P.friendsZ + (P.friendsTables - 0.5) * TABLE + 1.0);

  // ---- Front right: OOTD spot against the wall ----
  put('ootd', wall - 0.45, P.ootdZ, -Math.PI / 2);
  put('gardenUrn', wall - 0.9, P.ootdZ - 2.6);
  put('floralCloud', wall - 1.6, P.ootdZ);

  // ---- Right: standing tables in two neat rows from the OOTD spot to the middle, bar on the wall ----
  for (let z = P.standFrom; z <= P.standTo + 0.01; z += 3) for (const x of [inner, outer]) {
    if (x === outer && Math.abs(z - P.barZ) < 2.2) continue;   // keep the bar front clear
    put('cocktail', x, z, 0, 1, '#b7c7a3');
  }
  put('gardenBar', wall - 0.5, P.barZ, -Math.PI / 2);
  // cake table where the standing area ends, facing the aisle
  put('cake', mid, P.cakeZ, -Math.PI / 2);
  put('candelabra', mid, P.cakeZ - 1.2);
  put('candelabra', mid, P.cakeZ + 1.2);
  put('floralCloud', mid, P.cakeZ);
  put('floralCloud', mid, P.standFrom + 3);
  put('floralCloud', mid, P.standFrom + 12);

  // ---- Back left: activities, photobooth, guest check-in ----
  put('wishTree', -wall + 0.9, P.wishZ, Math.PI / 2);
  put('floralCloud', -mid, P.wishZ);
  put('photoBooth', -wall + 1.15, P.boothZ, Math.PI / 2);
  put('hydrangea', -(half + 2.2), P.boothZ - 1.2);
  put('checkIn', -(half + 3.4), P.checkZ);

  // ---- Back right: photo wall, floral swing, second OOTD spot, welcome sign ----
  put('hedgeWall', wall - 0.45, P.photoZ, -Math.PI / 2);
  put('hydrangea', wall - 1.05, P.photoZ - 1.9);
  put('hydrangea', wall - 1.05, P.photoZ + 1.9);
  put('floralSwing', wall - 0.7, P.swingZ, -Math.PI / 2);
  put('hydrangea', wall - 1.1, P.swingZ + 1.7);
  // small lounge facing the swing
  const lz = P.loungeZ, lx = inner + 0.5;
  put('rug', lx, lz);
  put('Sofa_01', lx - 1.35, lz, Math.PI / 2);
  put('ArmChair_01', lx + 0.2, lz - 1.45);
  put('ArmChair_01', lx + 0.2, lz + 1.45, Math.PI);
  put('coffee_table_round_01', lx - 0.2, lz);
  put('ootd', wall - 0.45, P.ootd2Z, -Math.PI / 2);
  put('welcome', half + 2.4, P.checkZ + 0.5);

  // ---- Entrance: gateway arch (flowers face the hall), lamps ----
  put('stoneArch', 0, P.gateZ, Math.PI, Math.max(1, Math.min(1.35, ((hall.height || 8) - 0.4) / 3.9)));
  pair('hydrangea', 2.75, P.gateZ + 0.4);
  pair('lampPost', half + 1.4, L - 4);

  // ---- Fill the free wall space: hydrangea beds with a blush uplight between them ----
  const near = (x, z, d) => items.some(it => Math.hypot(it.x - x, it.z - z) < d);
  for (let z = z0 + 2; z <= L - 4; z += 3) for (const sx of [-1, 1]) {
    const x = sx * (wall - 0.55);
    if (near(x, z, 2.2)) continue;
    if (Math.round((z - z0) / 3) % 2) put('uplight', x, z, 0, 1, '#f2c4cc');
    else put('hydrangea', x, z, sx > 0 ? -Math.PI / 2 : Math.PI / 2);
  }

  // Drop anything that would fall outside a smaller hall
  return items.filter(it => it.z > 0.4 && it.z < L - 0.5 && Math.abs(it.x) < wall - 0.2);
}
