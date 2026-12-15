// =============================================================================
// 3D Hall — Decor catalogue
// -----------------------------------------------------------------------------
// Everything the user can add to the hall lives here:
//   • "craft" pieces: wedding items built in code (always available, colourable)
//   • "ph"    pieces: real-life scanned / modelled CC0 objects from Poly Haven,
//                     streamed on demand at their true real-world size
//   • "glb"   pieces: Khronos sample models (bridal sofa, vase of flowers)
// All sizes are in metres. Every piece sits on y = 0 and faces +Z.
// =============================================================================
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// -----------------------------------------------------------------------------
// Colour swatches offered in the colour picker (name → hex)
// -----------------------------------------------------------------------------
export const SWATCHES = [
  ['Ivory', '#f3ecdf'], ['Blush', '#eab8bd'], ['Rose', '#c95f72'], ['Burgundy', '#7b2234'],
  ['Peach', '#f2b9a0'], ['Lavender', '#b8a6d8'], ['Sage', '#9fb38c'], ['Emerald', '#2f6b4f'],
  ['Dusty blue', '#8ea9c4'], ['Navy', '#23365f'], ['Champagne', '#e3cfa3'], ['Gold', '#c9a24b'],
  ['Charcoal', '#2b2b2e'], ['White', '#fbfbfb'], ['Olive velvet', '#4c6638'], ['Chocolate', '#4a2e24']
];

export const CATEGORIES = [
  { id: 'all', name: 'All' },
  { id: 'garden', name: 'English garden' },
  { id: 'seating', name: 'Seating' },
  { id: 'tables', name: 'Tables' },
  { id: 'flowers', name: 'Flowers & plants' },
  { id: 'lighting', name: 'Lighting' },
  { id: 'decor', name: 'Décor' },
  { id: 'stage', name: 'Stage & music' }
];

// -----------------------------------------------------------------------------
// Shared physically-based materials
// -----------------------------------------------------------------------------
const P = (o) => new THREE.MeshPhysicalMaterial(o);
export const MAT = {
  gold: P({ color: 0xdcb46e, metalness: 1, roughness: 0.24 }),
  brushedGold: P({ color: 0xc9a25c, metalness: 1, roughness: 0.42 }),
  silver: P({ color: 0xd9dde2, metalness: 1, roughness: 0.22 }),
  blackGloss: P({ color: 0x0d0d0f, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.04 }),
  blackMatte: P({ color: 0x1c1c1f, roughness: 0.62 }),
  grille: P({ color: 0x2a2a2e, roughness: 0.9 }),
  porcelain: P({ color: 0xfdfcf8, roughness: 0.16, clearcoat: 0.7 }),
  // Clear glass/acrylic as glossy transparent surfaces (true transmission would re-draw the whole hall each frame)
  glass: P({ color: 0xffffff, roughness: 0.04, transparent: true, opacity: 0.2, clearcoat: 1, clearcoatRoughness: 0.04, depthWrite: false }),
  acrylic: P({ color: 0xf4f8ff, roughness: 0.05, transparent: true, opacity: 0.28, clearcoat: 1, clearcoatRoughness: 0.05, depthWrite: false }),
  wood: P({ color: 0x5b3c27, roughness: 0.48, clearcoat: 0.35, clearcoatRoughness: 0.3 }),
  lightWood: P({ color: 0xbf9a71, roughness: 0.6 }),
  linen: P({ color: 0xf7f3ea, roughness: 0.9, sheen: 0.6, sheenRoughness: 0.7, sheenColor: 0xffffff }),
  fondant: P({ color: 0xfbf6ee, roughness: 0.55, sheen: 0.4, sheenColor: 0xffffff }),
  wax: P({ color: 0xfff2dc, roughness: 0.55, emissive: 0xffa14a, emissiveIntensity: 0.06 }),
  flame: new THREE.MeshBasicMaterial({ color: 0xffd08a }),
  leaf: P({ color: 0x3f6d36, roughness: 0.55, sheen: 0.3, sheenColor: 0x9fd18a, side: THREE.DoubleSide }),
  ivoryPetal: P({ color: 0xfaf4ea, roughness: 0.6, sheen: 0.8, sheenColor: 0xffffff }),
  cord: P({ color: 0xf5f5f5, roughness: 0.6 })
};
MAT.flame.toneMapped = false;
MAT.flame.color.setRGB(4, 2.5, 1.1); // HDR so candle flames gently bloom

// A per-piece colourable material (flagged so the colour picker can find it)
function tinted(hex, extra = {}) {
  const m = P({ color: hex, roughness: 0.82, sheen: 0.55, sheenRoughness: 0.6, sheenColor: 0xffffff, ...extra });
  m.userData.tint = true;
  return m;
}

// Mesh helper: add a shadow-casting mesh to a parent
function add(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

// Seeded random so a piece looks identical in its thumbnail and in the hall
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// -----------------------------------------------------------------------------
// Flower system: instanced roses with real petals + leaves (cheap, looks lush)
// -----------------------------------------------------------------------------
// Real petals: every bloom is built from curved, overlapping petals. The colours stored in the shape are
// multiplied with the flower's own colour: deep and warm in the heart, light at the petal tips.
const HEART = [0.66, 0.4, 0.42], TIP = [1.06, 1.03, 1.02];
/**
 * rings: [petals, reach, height, half width (radians), curl outwards, glow 0-1 (how light the ring is)]
 * across / along: how finely each petal is divided (more = smoother, for close up)
 */
function petalBloom(rings, across, along, scale = 1) {
  const pos = [], col = [], idx = [];
  rings.forEach(([n, reach, height, wide, curl, glow], ring) => {
    for (let k = 0; k < n; k++) {
      const turn = (k / n) * Math.PI * 2 + ring * 0.7, wob = 1 + 0.07 * Math.sin(k * 2.4 + ring);      // no two petals quite alike
      const first = pos.length / 3;
      for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) {
        const u = (i / across) * 2 - 1;
        const t = (j / along) * (1 - 0.2 * u * u);                              // rounded tip
        const out = reach * wob * Math.pow(Math.sin(t * Math.PI / 2), 0.75) + curl * t ** 4 + 0.05 * u;   // one edge tucks under the next petal
        const up = -0.5 + (height + 0.5) * Math.pow(t, 1.35) - curl * 0.55 * t ** 6 - 0.07 * u * u * t;
        const a = turn + u * wide * (0.45 + 0.55 * Math.sin(Math.min(1, t * 1.25) * Math.PI / 2));
        pos.push(Math.cos(a) * out * scale, up * scale, Math.sin(a) * out * scale);
        const light = Math.min(1, glow * 0.55 + 0.6 * t ** 1.5 * (0.55 + 0.45 * glow)) * (1 - 0.1 * u * u);
        for (let c = 0; c < 3; c++) col.push(HEART[c] + (TIP[c] - HEART[c]) * light);
      }
      const row = across + 1;
      for (let j = 0; j < along; j++) for (let i = 0; i < across; i++) {
        const q = first + j * row + i;
        if (j > 0) idx.push(q, q + 1, q + row);                                  // (the petal starts in a point)
        idx.push(q + 1, q + row + 1, q + row);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
// Garden rose for close up
const BLOOM_GEO = petalBloom([[3, 0.2, 0.62, 1.25, 0, 0.1], [4, 0.42, 0.6, 0.95, 0.03, 0.35], [5, 0.7, 0.48, 0.78, 0.1, 0.65], [6, 0.92, 0.2, 0.66, 0.16, 1]], 4, 4);
// Small open blossom with five petals, for the hanging strands and tiny flowers
const BLOSSOM_RINGS = [[3, 0.22, 0.3, 1.2, 0, 0], [5, 0.95, 0.3, 0.6, 0.15, 1]];
const BLOSSOM_GEO = petalBloom(BLOSSOM_RINGS, 2, 2);

// Flower materials show both sides of a petal and use the colours stored in the shape
const petalMats = new WeakMap();
function petalMat(m) {
  if (m.vertexColors) return m;
  if (!petalMats.has(m)) { const c = m.clone(); c.vertexColors = true; c.side = THREE.DoubleSide; petalMats.set(m, c); }
  return petalMats.get(m);
}

const LEAF_GEO = (() => {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(0.42, 0.45, 0, 1);
  s.quadraticCurveTo(-0.42, 0.45, 0, 0);
  return new THREE.ShapeGeometry(s, 5);
})();

const _q = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _c = new THREE.Color();

/**
 * Scatter blooms over a shape.
 * shape: 'dome' (half sphere), 'ball' (full sphere), 'plane' (vertical wall),
 *        'arc' (along a circle in the XY plane), 'ring' (flat ring)
 */
function flowers(parent, opt) {
  const {
    shape = 'dome', center = new THREE.Vector3(), radius = 0.2, count = 40, size = 0.045,
    mat, accent = MAT.ivoryPetal, accentShare = 0.25, leaves = 0.6, seed = 7,
    width = 1, height = 1, arcFrom = 0, arcTo = Math.PI, depth = 0.12, centers = null,
    low = false, shadows = true      // low: lighter bloom shape · shadows: cast shadows
  } = opt;
  const tiny = size < 0.036, geo = tiny ? BLOSSOM_GEO : low ? BLOOM_MID : BLOOM_GEO;
  const r = rng(seed);
  const nAccent = Math.round(count * accentShare);
  const nMain = count - nAccent;
  const main = new THREE.InstancedMesh(geo, petalMat(mat), nMain);
  const acc = new THREE.InstancedMesh(geo, petalMat(accent), Math.max(1, nAccent));
  const nLeaves = Math.round(count * leaves);
  const leaf = new THREE.InstancedMesh(LEAF_GEO, MAT.leaf, Math.max(1, nLeaves));
  for (const im of [main, acc, leaf]) { im.castShadow = shadows; im.receiveShadow = true; im.userData.keep = true; }

  const sample = () => {
    const dir = new THREE.Vector3();
    const pos = new THREE.Vector3();
    if (shape === 'plane') {
      pos.set((r() - 0.5) * width, r() * height, (r() - 0.3) * depth * 0.6);
      dir.set((r() - 0.5) * 0.5, (r() - 0.5) * 0.5, 1).normalize();
    } else if (shape === 'arc') {
      const a = arcFrom + r() * (arcTo - arcFrom);
      const spread = (r() - 0.5) * depth;
      pos.set(Math.cos(a) * (radius + spread), Math.sin(a) * (radius + spread), (r() - 0.5) * depth);
      dir.set(Math.cos(a) * 0.4 + (r() - 0.5), Math.sin(a) * 0.4 + (r() - 0.5), 0.9).normalize();
    } else if (shape === 'ring') {
      const a = r() * Math.PI * 2;
      const rr = radius + (r() - 0.5) * depth;
      pos.set(Math.cos(a) * rr, r() * depth * 0.5, Math.sin(a) * rr);
      dir.set(Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5).normalize();
    } else {
      dir.set(r() * 2 - 1, shape === 'ball' ? r() * 2 - 1 : r() * 1.15 - 0.15, r() * 2 - 1).normalize();
      pos.copy(dir).multiplyScalar(radius * (0.88 + r() * 0.14));
    }
    pos.add(centers ? centers[Math.floor(r() * centers.length)] : center);
    return { pos, dir };
  };

  const place = (im, i, sc) => {
    const { pos, dir } = sample();
    _q.setFromUnitVectors(_up, dir);
    _m.compose(pos, _q, _s.setScalar(sc));
    im.setMatrixAt(i, _m);
    const shade = 0.78 + r() * 0.22;
    im.setColorAt(i, _c.setRGB(shade, shade, shade));
  };
  for (let i = 0; i < nMain; i++) place(main, i, size * (0.75 + r() * 0.5));
  for (let i = 0; i < nAccent; i++) place(acc, i, size * (0.7 + r() * 0.45));
  for (let i = 0; i < nLeaves; i++) {
    const { pos, dir } = sample();
    _q.setFromUnitVectors(_up, dir);
    _q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 1.2 - 0.6, r() * 6.28, 0)));
    _m.compose(_p.copy(pos).addScaledVector(dir, -size * 0.6), _q, _s.setScalar(size * (1.6 + r() * 1.3)));
    leaf.setMatrixAt(i, _m);
    const g = 0.75 + r() * 0.3;
    leaf.setColorAt(i, _c.setRGB(g, g, g));
  }
  if (nAccent === 0) acc.count = 0;
  if (nLeaves === 0) leaf.count = 0;
  main.userData.lod = acc.userData.lod = tiny ? 'tiny' : low ? 'small' : 'bloom';
  leaf.userData.lod = 'leaf';
  for (const im of [main, acc, leaf]) im.userData.full = im.count;
  parent.add(main, acc, leaf);
  return main;
}

// ---- Level of detail: flowers far away use simpler, slightly bigger shapes and fewer of them ----
const BLOOM_MID = petalBloom([[3, 0.26, 0.6, 1.25, 0, 0.1], [4, 0.6, 0.52, 0.98, 0.08, 0.5], [5, 0.95, 0.22, 0.8, 0.14, 1]], 2, 2, 1.06);   // 72 triangles
const FAR_RINGS = [[3, 0.42, 0.55, 1.2, 0, 0.3], [5, 0.95, 0.25, 0.82, 0.1, 1]];
const BLOOM_FAR = petalBloom(FAR_RINGS, 2, 1, 1.3);                    // 16 triangles, still petals
const BLOOM_FARTHEST = petalBloom([[5, 0.95, 0.35, 0.85, 0, 0.85]], 2, 1, 1.75);
const farLeaf = (k) => {                                               // 2 triangles
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.24 * k, 0.5 * k, 0, 0, k, 0, -0.24 * k, 0.5 * k, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0.5, 0, 1, 0.5, 0.5, 1, 0, 0.5], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};
const LEAF_FAR = farLeaf(1.2), LEAF_FARTHEST = farLeaf(1.5);
const DETAIL = {
  bloom: [[BLOOM_GEO, 1], [BLOOM_MID, 1], [BLOOM_FAR, 0.65], [BLOOM_FARTHEST, 0.38]],
  small: [[BLOOM_MID, 1], [BLOOM_MID, 1], [BLOOM_FAR, 0.65], [BLOOM_FARTHEST, 0.38]],
  tiny: [[BLOSSOM_GEO, 1], [BLOSSOM_GEO, 1], [BLOOM_FAR, 0.65], [BLOOM_FARTHEST, 0.38]],
  leaf: [[LEAF_GEO, 1], [LEAF_GEO, 1], [LEAF_FAR, 0.6], [LEAF_FARTHEST, 0.32]]
};
// Level 0 = close up … 3 = far away
export function setDetail(meshes, level) {
  for (const im of meshes) {
    const { lod, full } = im.userData;
    const [geo, share] = DETAIL[lod][level];
    im.geometry = geo;
    im.count = Math.ceil(full * share);
  }
}

// Wavy table-cloth drape (lathe profile + folds)
function clothDrape(radius, height, mat, folds = 22) {
  const pts = [new THREE.Vector2(0, height + 0.004), new THREE.Vector2(radius, height + 0.004)];
  const steps = 14;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    pts.push(new THREE.Vector2(radius + 0.015 + t * t * 0.07, height * (1 - t) + 0.004));
  }
  const geo = new THREE.LatheGeometry(pts, 72);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const rr = Math.hypot(x, z);
    if (rr < radius * 0.98) continue;
    const t = THREE.MathUtils.clamp((height - y) / height, 0, 1);
    const a = Math.atan2(z, x);
    const nr = rr + t * (0.028 * Math.sin(a * folds) + 0.01 * Math.sin(a * folds * 2.3 + 1));
    p.setX(i, Math.cos(a) * nr);
    p.setZ(i, Math.sin(a) * nr);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = m.receiveShadow = true;
  return m;
}

// Candle with a flickering flame (flame kept un-merged so it can animate)
function candle(parent, x, z, h, r, y0 = 0) {
  add(parent, new THREE.CylinderGeometry(r, r, h, 20), MAT.wax, x, y0 + h / 2, z);
  const flame = new THREE.Mesh(new THREE.SphereGeometry(r * 0.32, 10, 8), MAT.flame);
  flame.scale.set(1, 2.2, 1);
  flame.position.set(x, y0 + h + r * 0.55, z);
  flame.userData.keep = true;
  flame.userData.flame = true;
  parent.add(flame);
}

// =============================================================================
// CRAFT BUILDERS  (each returns a THREE.Group, origin on the floor, facing +Z)
// =============================================================================
function chiavari(cushionMat = MAT.linen) {
  const g = new THREE.Group();
  const leg = new THREE.CylinderGeometry(0.011, 0.014, 0.46, 10);
  for (const [x, z] of [[-0.18, 0.18], [0.18, 0.18]]) add(g, leg, MAT.gold, x, 0.23, z);
  const backLeg = new THREE.CylinderGeometry(0.012, 0.014, 0.98, 10);
  for (const x of [-0.18, 0.18]) add(g, backLeg, MAT.gold, x, 0.49, -0.19, -0.06);
  const bar = new THREE.CylinderGeometry(0.008, 0.008, 0.36, 8);
  for (const y of [0.64, 0.8, 0.95]) add(g, bar, MAT.gold, 0, y, -0.19 - (y - 0.49) * 0.06, 0, 0, Math.PI / 2);
  const sp = new THREE.CylinderGeometry(0.006, 0.006, 0.3, 8);
  for (const x of [-0.11, -0.037, 0.037, 0.11]) add(g, sp, MAT.gold, x, 0.8, -0.2, -0.06);
  add(g, new THREE.BoxGeometry(0.4, 0.028, 0.4), MAT.gold, 0, 0.455, 0);
  const st = new THREE.CylinderGeometry(0.006, 0.006, 0.36, 6);
  add(g, st, MAT.gold, 0, 0.16, 0.18, 0, 0, Math.PI / 2);
  add(g, st, MAT.gold, 0, 0.16, -0.19, 0, 0, Math.PI / 2);
  add(g, st, MAT.gold, -0.18, 0.16, 0, Math.PI / 2);
  add(g, st, MAT.gold, 0.18, 0.16, 0, Math.PI / 2);
  add(g, new RoundedBoxGeometry(0.4, 0.055, 0.38, 3, 0.02), cushionMat, 0, 0.495, 0.005);
  return g;
}

function ghostChair() {
  const g = new THREE.Group();
  add(g, new RoundedBoxGeometry(0.44, 0.03, 0.42, 3, 0.012), MAT.acrylic, 0, 0.46, 0);
  const s = new THREE.Shape();
  s.moveTo(-0.2, 0); s.lineTo(0.2, 0); s.lineTo(0.2, 0.3);
  s.absarc(0, 0.3, 0.2, 0, Math.PI, false);
  s.lineTo(-0.2, 0);
  const hole = new THREE.Path();
  hole.moveTo(-0.14, 0.08); hole.lineTo(0.14, 0.08); hole.lineTo(0.14, 0.3);
  hole.absarc(0, 0.3, 0.14, 0, Math.PI, false);
  hole.lineTo(-0.14, 0.08);
  s.holes.push(hole);
  const back = add(g, new THREE.ExtrudeGeometry(s, { depth: 0.022, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 24 }), MAT.acrylic, 0, 0.47, -0.21, -0.1);
  back.castShadow = false;
  const leg = new RoundedBoxGeometry(0.034, 0.47, 0.034, 2, 0.01);
  for (const [x, z, rx, rz] of [[-0.19, 0.17, 0.06, -0.05], [0.19, 0.17, 0.06, 0.05], [-0.19, -0.18, -0.08, -0.05], [0.19, -0.18, -0.08, 0.05]]) {
    add(g, leg, MAT.acrylic, x, 0.23, z, rx, 0, rz);
  }
  return g;
}

function banquetSet(tint) {
  const g = new THREE.Group();
  const cloth = tinted(tint, { roughness: 0.86 });
  g.add(clothDrape(0.9, 0.76, cloth));
  // place settings
  const charger = new THREE.CylinderGeometry(0.16, 0.16, 0.008, 40);
  const plate = new THREE.CylinderGeometry(0.13, 0.11, 0.014, 40);
  const glassGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.001, 0), new THREE.Vector2(0.035, 0.002), new THREE.Vector2(0.006, 0.01),
    new THREE.Vector2(0.005, 0.1), new THREE.Vector2(0.03, 0.13), new THREE.Vector2(0.038, 0.19), new THREE.Vector2(0.034, 0.21)
  ], 20);
  const napkin = new THREE.BoxGeometry(0.1, 0.02, 0.06);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const cx = Math.cos(a), cz = Math.sin(a);
    add(g, charger, MAT.gold, cx * 0.68, 0.768, cz * 0.68);
    add(g, plate, MAT.porcelain, cx * 0.68, 0.78, cz * 0.68);
    add(g, napkin, MAT.linen, cx * 0.68, 0.795, cz * 0.68, 0, -a, 0.3);
    add(g, glassGeo, MAT.glass, cx * 0.56 + cz * 0.12, 0.765, cz * 0.56 - cx * 0.12);
    const ch = chiavari();
    ch.position.set(cx * 1.22, 0, cz * 1.22);
    ch.rotation.y = Math.atan2(-cx, -cz);
    g.add(ch);
  }
  // tall gold centrepiece with a ball of blooms
  add(g, new THREE.CylinderGeometry(0.11, 0.14, 0.02, 32), MAT.gold, 0, 0.77, 0);
  add(g, new THREE.CylinderGeometry(0.018, 0.026, 0.55, 16), MAT.gold, 0, 1.05, 0);
  add(g, new THREE.CylinderGeometry(0.09, 0.03, 0.06, 24), MAT.gold, 0, 1.34, 0);
  const petal = P({ color: 0xeab8bd, roughness: 0.6, sheen: 0.8, sheenColor: 0xffffff });
  flowers(g, { shape: 'ball', center: new THREE.Vector3(0, 1.46, 0), radius: 0.2, count: 70, size: 0.04, mat: petal, seed: 3 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    candle(g, Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.06 + (i % 2) * 0.04, 0.025, 0.766);
  }
  return g;
}

function longTable(tint) {
  const g = new THREE.Group();
  const cloth = tinted(tint, { roughness: 0.86 });
  const L = 2.4, W = 0.95, H = 0.76;
  const top = add(g, new RoundedBoxGeometry(L + 0.06, 0.02, W + 0.06, 2, 0.008), cloth, 0, H, 0);
  top.receiveShadow = true;
  // draped sides (wavy planes)
  const drape = (w) => {
    const geo = new THREE.PlaneGeometry(w, H, Math.round(w * 30), 6);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = (H / 2 - p.getY(i)) / H;
      p.setZ(i, Math.sin(p.getX(i) * 26) * 0.018 * t + t * 0.04);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const side = drape(L + 0.06), end = drape(W + 0.06);
  for (const s of [-1, 1]) {
    add(g, side, cloth, 0, H / 2, s * (W / 2 + 0.03), 0, s > 0 ? 0 : Math.PI);
    add(g, end, cloth, s * (L / 2 + 0.03), H / 2, 0, 0, s * Math.PI / 2);
  }
  add(g, new THREE.BoxGeometry(L * 0.92, 0.004, 0.34), MAT.linen, 0, H + 0.013, 0);
  const petal = P({ color: 0xf3ecdf, roughness: 0.6, sheen: 0.8, sheenColor: 0xffffff });
  for (const x of [-0.75, 0, 0.75]) {
    flowers(g, { shape: 'dome', center: new THREE.Vector3(x, H + 0.02, 0), radius: 0.16, count: 36, size: 0.035, mat: petal, accent: P({ color: 0xeab8bd, roughness: 0.6 }), seed: 11 + x * 10 });
  }
  for (const x of [-0.4, 0.4]) candle(g, x, 0, 0.22, 0.022, H + 0.015);
  for (let i = 0; i < 8; i++) {
    const s = i < 4 ? 1 : -1;
    const x = -0.9 + (i % 4) * 0.6;
    add(g, new THREE.CylinderGeometry(0.13, 0.11, 0.014, 32), MAT.porcelain, x, H + 0.018, s * 0.3);
    const ch = chiavari();
    ch.position.set(x, 0, s * 0.72);
    ch.rotation.y = s > 0 ? Math.PI : 0;
    g.add(ch);
  }
  return g;
}

const DRINK = P({ color: 0xeec27a, roughness: 0.15 });
function cocktailTable(tint) {
  const g = new THREE.Group();
  const cover = tinted(tint, { roughness: 0.7, sheen: 0.8 });
  const pts = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const y = 1.08 * t;
    const r = 0.3 - Math.sin(t * Math.PI) * 0.21 + (t > 0.95 ? (t - 0.95) * 0.6 : 0);
    pts.push(new THREE.Vector2(Math.max(0.04, r), y));
  }
  pts.push(new THREE.Vector2(0.31, 1.1), new THREE.Vector2(0, 1.11));
  add(g, new THREE.LatheGeometry(pts, 48), cover);
  // blush posy in a gold pot, a tealight and two drinks
  add(g, new THREE.CylinderGeometry(0.06, 0.045, 0.1, 24), MAT.gold, 0, 1.16, 0);
  flowers(g, { shape: 'dome', center: new THREE.Vector3(0, 1.26, 0), radius: 0.12, count: 34, size: 0.042, mat: BLOOM.blush, accent: MAT.ivoryPetal, accentShare: 0.4, leaves: 1, seed: 5, low: true });
  add(g, new THREE.TorusGeometry(0.098, 0.014, 10, 36), MAT.gold, 0, 0.54, 0, Math.PI / 2);   // sash ring at the waist
  candle(g, 0.17, 0.12, 0.035, 0.022, 1.11);
  for (const [x, z] of [[-0.19, 0.08], [-0.1, 0.2]]) {
    add(g, new THREE.CylinderGeometry(0.028, 0.028, 0.004, 16), MAT.glass, x, 1.113, z);
    add(g, new THREE.CylinderGeometry(0.003, 0.003, 0.08, 6), MAT.glass, x, 1.155, z);
    add(g, new THREE.CylinderGeometry(0.023, 0.014, 0.12, 16), MAT.glass, x, 1.25, z);
    add(g, new THREE.CylinderGeometry(0.018, 0.012, 0.08, 14), DRINK, x, 1.237, z);
  }
  return g;
}

function cakeTable(tint) {
  const g = new THREE.Group();
  g.add(clothDrape(0.45, 0.76, MAT.linen, 16));
  add(g, new THREE.CylinderGeometry(0.17, 0.2, 0.08, 40), MAT.gold, 0, 0.8, 0);
  const tiers = [[0.15, 0.16], [0.115, 0.14], [0.08, 0.12]];
  let y = 0.84;
  for (const [r, h] of tiers) {
    add(g, new THREE.CylinderGeometry(r, r, h, 48), MAT.fondant, 0, y + h / 2, 0);
    add(g, new THREE.TorusGeometry(r, 0.006, 8, 48), MAT.gold, 0, y + 0.006, 0, Math.PI / 2);
    y += h;
  }
  const petal = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  flowers(g, { shape: 'arc', center: new THREE.Vector3(0.05, 1.05, 0.13), radius: 0.15, count: 26, size: 0.028, mat: petal, arcFrom: -1.2, arcTo: 1.6, depth: 0.08, seed: 21 });
  flowers(g, { shape: 'dome', center: new THREE.Vector3(0, y, 0), radius: 0.06, count: 10, size: 0.026, mat: petal, seed: 22 });
  return g;
}

function flowerArch(tint) {
  const g = new THREE.Group();
  const R = 1.25;
  add(g, new THREE.TorusGeometry(R, 0.028, 12, 96), MAT.gold, 0, R + 0.08, 0);
  for (const s of [-1, 1]) {
    add(g, new RoundedBoxGeometry(0.5, 0.05, 0.3, 2, 0.015), MAT.gold, s * 0.35, 0.025, 0);
    add(g, new THREE.CylinderGeometry(0.018, 0.018, 0.16, 8), MAT.gold, s * 0.12, 0.12, 0);
  }
  const petal = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  const c = new THREE.Vector3(0, R + 0.08, 0);
  flowers(g, { shape: 'arc', center: c, radius: R, count: 260, size: 0.055, mat: petal, arcFrom: 1.75, arcTo: 3.55, depth: 0.26, leaves: 0.9, seed: 31 });
  flowers(g, { shape: 'arc', center: c, radius: R, count: 130, size: 0.05, mat: petal, arcFrom: -0.9, arcTo: 0.05, depth: 0.22, leaves: 0.9, seed: 32 });
  // sheer drape across the top
  const geo = new THREE.PlaneGeometry(2.2, 2.2, 40, 20);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, Math.sin(x * 9) * 0.03 * (1.1 - y / 2.2));
  }
  geo.computeVertexNormals();
  const sheer = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.9, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
  const d = new THREE.Mesh(geo, sheer);
  d.position.set(0.35, 1.25, -0.06);
  d.rotation.z = 0.05;
  d.userData.keep = true;
  g.add(d);
  return g;
}

function flowerPillar(tint) {
  const g = new THREE.Group();
  const H = 1.05;
  for (const [x, z] of [[-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.12, 0.12]]) {
    add(g, new THREE.CylinderGeometry(0.008, 0.008, H, 8), MAT.gold, x, H / 2, z);
  }
  for (const y of [0.01, 0.35, 0.7, H]) add(g, new THREE.BoxGeometry(0.26, 0.012, 0.26), MAT.gold, 0, y, 0);
  const petal = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  flowers(g, { shape: 'ball', center: new THREE.Vector3(0, H + 0.2, 0), radius: 0.28, count: 120, size: 0.05, mat: petal, leaves: 0.8, seed: 41 });
  return g;
}

function roseCenterpiece(tint) {
  const g = new THREE.Group();
  add(g, new THREE.CylinderGeometry(0.075, 0.065, 0.26, 32, 1, true), MAT.glass, 0, 0.13, 0);
  add(g, new THREE.CylinderGeometry(0.065, 0.065, 0.01, 32), MAT.glass, 0, 0.005, 0);
  for (let i = 0; i < 9; i++) {
    const a = i * 0.7;
    add(g, new THREE.CylinderGeometry(0.004, 0.004, 0.28, 5), MAT.leaf, Math.cos(a) * 0.025, 0.15, Math.sin(a) * 0.025, Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1);
  }
  const petal = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  flowers(g, { shape: 'dome', center: new THREE.Vector3(0, 0.28, 0), radius: 0.12, count: 26, size: 0.035, mat: petal, leaves: 0.5, seed: 51 });
  return g;
}

function flowerWall(tint) {
  const g = new THREE.Group();
  const W = 2.4, H = 2.4;
  add(g, new THREE.BoxGeometry(W, H, 0.06), MAT.leaf, 0, H / 2 + 0.12, -0.04);
  for (const s of [-1, 1]) {
    add(g, new THREE.BoxGeometry(0.06, 0.12, 0.6), MAT.gold, s * (W / 2 - 0.1), 0.06, 0);
  }
  const petal = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  const f = new THREE.Group();
  f.position.set(0, 0.12, 0);
  flowers(f, { shape: 'plane', width: W, height: H, count: 900, size: 0.062, mat: petal, accentShare: 0.3, leaves: 0.25, depth: 0.1, seed: 61 });
  g.add(f);
  return g;
}

function tieredUmbrella(tint) {
  const g = new THREE.Group();
  const canopy = tinted(tint, { metalness: 0.75, roughness: 0.32, sheen: 0, side: THREE.DoubleSide });
  add(g, new THREE.CylinderGeometry(0.03, 0.042, 3.7, 14), MAT.wood, 0, 1.85, 0);
  add(g, new THREE.CylinderGeometry(0.22, 0.26, 0.06, 32), MAT.brushedGold, 0, 0.03, 0);
  const tiers = [{ y: 2.28, r: 0.72, h: 0.28 }, { y: 2.92, r: 0.56, h: 0.25 }, { y: 3.48, r: 0.41, h: 0.22 }];
  for (const t of tiers) {
    const pts = [new THREE.Vector2(0.035, t.h), new THREE.Vector2(t.r * 0.35, t.h * 0.72), new THREE.Vector2(t.r * 0.75, t.h * 0.32), new THREE.Vector2(t.r, 0), new THREE.Vector2(t.r * 1.03, -0.05)];
    add(g, new THREE.LatheGeometry(pts, 32), canopy, 0, t.y, 0);
    add(g, new THREE.TorusGeometry(t.r * 1.02, 0.012, 6, 48), MAT.gold, 0, t.y - 0.045, 0, Math.PI / 2);
    const bead = new THREE.ConeGeometry(0.018, 0.1, 6);
    for (let b = 0; b < 18; b++) {
      const a = (b / 18) * Math.PI * 2;
      add(g, bead, MAT.gold, Math.cos(a) * t.r, t.y - 0.1, Math.sin(a) * t.r, Math.PI);
    }
  }
  const finial = [new THREE.Vector2(0.06, 0), new THREE.Vector2(0.08, 0.08), new THREE.Vector2(0.035, 0.16), new THREE.Vector2(0.048, 0.22), new THREE.Vector2(0, 0.44)];
  add(g, new THREE.LatheGeometry(finial, 16), MAT.gold, 0, 3.7, 0);
  return g;
}

let signFontReady = false;
// Pieces with lettering wait for the sign font (3 seconds at most), or their words come out too wide
const LETTERED = new Set(['welcome', 'hedgeWall', 'ootd', 'photoBooth', 'checkIn', 'wishTree', 'phoneBook', 'polaroidBook', 'snackCart']);
const signFont = !document.fonts ? Promise.resolve() : Promise.race([
  Promise.all(['500', '600', 'italic 500', 'italic 600'].map(f => document.fonts.load(`${f} 40px "Cormorant Garamond"`))).then(() => { signFontReady = true; }),
  new Promise(ok => setTimeout(ok, 3000))
]).catch(() => {});
function welcomeSign(tint) {
  const g = new THREE.Group();
  const legGeo = new THREE.CylinderGeometry(0.016, 0.02, 1.7, 8);
  add(g, legGeo, MAT.wood, -0.28, 0.83, 0.08, -0.12, 0, 0.06);
  add(g, legGeo, MAT.wood, 0.28, 0.83, 0.08, -0.12, 0, -0.06);
  add(g, legGeo, MAT.wood, 0, 0.8, -0.24, 0.24);
  add(g, new THREE.BoxGeometry(0.7, 0.03, 0.06), MAT.wood, 0, 0.72, 0.13, -0.12);
  // board with lettering
  const c = document.createElement('canvas');
  c.width = 512; c.height = 720;
  const x = c.getContext('2d');
  x.fillStyle = '#fbf7ef'; x.fillRect(0, 0, 512, 720);
  x.strokeStyle = '#c9a24b'; x.lineWidth = 10; x.strokeRect(22, 22, 468, 676);
  x.lineWidth = 2; x.strokeRect(40, 40, 432, 640);
  x.fillStyle = '#6b5a3c'; x.textAlign = 'center';
  x.font = `italic 600 92px ${signFontReady ? '"Cormorant Garamond"' : 'Georgia'}, serif`;
  x.fillText('Welcome', 256, 300);
  x.font = `500 30px ${signFontReady ? '"Cormorant Garamond"' : 'Georgia'}, serif`;
  x.fillText('TO OUR WEDDING', 256, 360);
  x.font = `italic 44px ${signFontReady ? '"Cormorant Garamond"' : 'Georgia'}, serif`;
  x.fillText('Aisyah & Daniel', 256, 450);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const face = P({ map: tex, roughness: 0.75 });
  const boardMats = [MAT.porcelain, MAT.porcelain, MAT.porcelain, MAT.porcelain, face, MAT.porcelain];
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.87, 0.02), boardMats);
  board.position.set(0, 1.18, 0.12);
  board.rotation.x = -0.12;
  board.castShadow = true;
  board.userData.keep = true;
  g.add(board);
  const petal = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  const corner = new THREE.Group();
  corner.position.set(-0.26, 1.55, 0.17);
  corner.rotation.x = -0.12;
  flowers(corner, { shape: 'dome', radius: 0.1, count: 30, size: 0.028, mat: petal, leaves: 0.9, seed: 71 });
  g.add(corner);
  return g;
}

function aisleRunner(tint) {
  const g = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 256; c.height = 1024;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 256, 1024);
  x.strokeStyle = 'rgba(0,0,0,0.18)'; x.lineWidth = 4;
  x.strokeRect(14, -10, 228, 1044);
  x.lineWidth = 2; x.strokeRect(26, -10, 204, 1044);
  for (let y = 60; y < 1024; y += 128) {
    x.beginPath(); x.ellipse(128, y, 34, 50, 0, 0, Math.PI * 2); x.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 4);
  const m = tinted(tint, { map: tex, roughness: 0.92 });
  const r = add(g, new THREE.BoxGeometry(1.2, 0.012, 12), m, 0, 0.006, 0);
  r.castShadow = false;
  const petal = tinted(tint, { roughness: 0.6 });
  const pg = new THREE.Group();
  const rand = rng(81);
  const im = new THREE.InstancedMesh(new THREE.CircleGeometry(0.02, 8), petal, 220);
  for (let i = 0; i < 220; i++) {
    const side = rand() < 0.5 ? -1 : 1;
    _m.compose(_p.set(side * (0.45 + rand() * 0.2), 0.014, (rand() - 0.5) * 11.8), _q.setFromEuler(new THREE.Euler(-Math.PI / 2 + (rand() - 0.5) * 0.4, 0, rand() * 6)), _s.setScalar(0.7 + rand() * 0.8));
    im.setMatrixAt(i, _m);
  }
  im.userData.keep = true;
  im.receiveShadow = true;
  pg.add(im);
  g.add(pg);
  return g;
}

function danceFloor() {
  const g = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const x = c.getContext('2d');
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    x.fillStyle = (i + j) % 2 ? '#141416' : '#f4f1ea';
    x.fillRect(i * 64, j * 64, 64, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = P({ map: tex, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03 });
  const f = add(g, new THREE.BoxGeometry(5, 0.03, 5), m, 0, 0.015, 0);
  f.castShadow = false;
  for (const [w, d, px, pz] of [[5.08, 0.04, 0, 2.52], [5.08, 0.04, 0, -2.52], [0.04, 5, 2.52, 0], [0.04, 5, -2.52, 0]]) {
    add(g, new THREE.BoxGeometry(w, 0.035, d), MAT.gold, px, 0.017, pz);
  }
  return g;
}

function candleCluster() {
  const g = new THREE.Group();
  add(g, new THREE.CylinderGeometry(0.2, 0.2, 0.012, 48), MAT.silver, 0, 0.006, 0);
  const set = [[0, 0, 0.3, 0.045], [0.1, 0.05, 0.2, 0.04], [-0.09, 0.07, 0.16, 0.038], [0.04, -0.11, 0.12, 0.035], [-0.07, -0.08, 0.24, 0.04]];
  for (const [x, z, h, r] of set) candle(g, x, z, h, r, 0.012);
  return g;
}

function candelabra() {
  const g = new THREE.Group();
  add(g, new THREE.CylinderGeometry(0.16, 0.2, 0.05, 32), MAT.gold, 0, 0.025, 0);
  add(g, new THREE.CylinderGeometry(0.02, 0.03, 1.35, 16), MAT.gold, 0, 0.7, 0);
  for (const y of [0.3, 0.9]) add(g, new THREE.SphereGeometry(0.04, 16, 12), MAT.gold, 0, y, 0);
  const arms = [-1, -0.5, 0.5, 1];
  for (const a of arms) {
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 1.3, 0), new THREE.Vector3(a * 0.3, 1.2, 0), new THREE.Vector3(a * 0.32, 1.45, 0));
    add(g, new THREE.TubeGeometry(curve, 16, 0.011, 8), MAT.gold);
    add(g, new THREE.CylinderGeometry(0.035, 0.02, 0.03, 16), MAT.gold, a * 0.32, 1.46, 0);
    candle(g, a * 0.32, 0, 0.16, 0.017, 1.475);
  }
  add(g, new THREE.CylinderGeometry(0.035, 0.02, 0.03, 16), MAT.gold, 0, 1.39, 0);
  candle(g, 0, 0, 0.2, 0.018, 1.405);
  return g;
}

function uplight(tint) {
  const g = new THREE.Group();
  add(g, new RoundedBoxGeometry(0.16, 0.12, 0.16, 2, 0.02), MAT.blackMatte, 0, 0.06, 0);
  add(g, new THREE.CylinderGeometry(0.055, 0.055, 0.012, 24), MAT.flame, 0, 0.125, 0);
  const beamMat = new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  beamMat.userData.tint = true;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.06, 3.2, 32, 1, true), beamMat);
  beam.position.y = 1.72;
  beam.userData.keep = true;
  beam.userData.beam = true;
  g.add(beam);
  return g;
}

function speakerTower() {
  const g = new THREE.Group();
  // tripod legs: from the pole collar (y 0.62) out to the floor
  const top = new THREE.Vector3(0, 0.62, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const foot = new THREE.Vector3(Math.cos(a) * 0.42, 0.01, Math.sin(a) * 0.42);
    const len = top.distanceTo(foot);
    const leg = add(g, new THREE.CylinderGeometry(0.012, 0.012, len, 8), MAT.blackMatte);
    leg.position.copy(top).add(foot).multiplyScalar(0.5);
    leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(foot).normalize());
  }
  add(g, new THREE.CylinderGeometry(0.02, 0.02, 1.2, 10), MAT.blackMatte, 0, 0.9, 0);
  add(g, new RoundedBoxGeometry(0.36, 0.58, 0.32, 3, 0.03), MAT.blackMatte, 0, 1.7, 0);
  add(g, new THREE.BoxGeometry(0.32, 0.5, 0.005), MAT.grille, 0, 1.7, 0.162);
  add(g, new THREE.CylinderGeometry(0.11, 0.11, 0.01, 32), MAT.blackGloss, 0, 1.62, 0.166, Math.PI / 2);
  add(g, new THREE.CylinderGeometry(0.04, 0.04, 0.01, 24), MAT.blackGloss, 0, 1.86, 0.166, Math.PI / 2);
  return g;
}

function micStand() {
  const g = new THREE.Group();
  add(g, new THREE.CylinderGeometry(0.14, 0.15, 0.02, 40), MAT.blackGloss, 0, 0.01, 0);
  add(g, new THREE.CylinderGeometry(0.01, 0.012, 1.45, 10), MAT.silver, 0, 0.74, 0);
  add(g, new THREE.CylinderGeometry(0.014, 0.01, 0.16, 12), MAT.blackMatte, 0, 1.5, 0.05, 0.5);
  add(g, new THREE.SphereGeometry(0.024, 16, 12), MAT.grille, 0, 1.58, 0.09);
  return g;
}

function grandPiano(tint) {
  const g = new THREE.Group();
  const body = tinted(tint, { roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.03, sheen: 0 });
  const s = new THREE.Shape();
  s.moveTo(-0.74, 0);
  s.lineTo(0.74, 0);
  s.lineTo(0.74, -0.55);
  s.bezierCurveTo(0.74, -1.1, 0.1, -1.0, 0.05, -1.45);
  s.bezierCurveTo(0, -1.9, -0.3, -1.95, -0.55, -1.9);
  s.bezierCurveTo(-0.74, -1.85, -0.74, -1.5, -0.74, -1.2);
  s.lineTo(-0.74, 0);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, curveSegments: 32 });
  // body: shape lies flat (extends toward -Z), 0.3 m deep rim from y 0.70 to 1.00
  add(g, geo, body, 0, 1.0, 0, Math.PI / 2);
  // open lid, hinged along the straight (left) side
  const lidGeo = new THREE.ExtrudeGeometry(s, { depth: 0.015, bevelEnabled: false, curveSegments: 32 });
  lidGeo.rotateX(Math.PI / 2);
  lidGeo.translate(0.74, 0.015, 0);
  const lidPivot = new THREE.Group();
  lidPivot.position.set(-0.75, 1.02, 0);
  add(lidPivot, lidGeo, body);
  lidPivot.rotation.z = 0.55;
  g.add(lidPivot);
  add(g, new THREE.CylinderGeometry(0.008, 0.008, 0.62, 8), MAT.blackMatte, 0.32, 1.3, -0.95, 0, 0, 0.35);
  // legs
  const leg = new THREE.CylinderGeometry(0.045, 0.035, 0.72, 16);
  for (const [x, z] of [[-0.62, -0.12], [0.62, -0.12], [-0.4, -1.75]]) add(g, leg, body, x, 0.36, z);
  // keyboard
  add(g, new THREE.BoxGeometry(1.48, 0.1, 0.32), body, 0, 0.66, 0.15);
  add(g, new THREE.BoxGeometry(1.24, 0.025, 0.15), MAT.porcelain, 0, 0.72, 0.16);
  const bk = new THREE.BoxGeometry(0.012, 0.018, 0.09);
  for (let i = 0; i < 36; i++) {
    const n = i % 5;
    const oct = Math.floor(i / 5);
    const x = -0.6 + oct * 0.168 + [0.02, 0.045, 0.09, 0.115, 0.14][n];
    add(g, bk, MAT.blackGloss, x, 0.74, 0.135);
  }
  add(g, new THREE.BoxGeometry(0.6, 0.22, 0.012), body, 0, 1.1, -0.06, -0.25);
  add(g, new RoundedBoxGeometry(0.8, 0.48, 0.36, 2, 0.03), body, 0, 0.24, 0.65);
  add(g, new RoundedBoxGeometry(0.8, 0.06, 0.36, 2, 0.02), MAT.blackMatte, 0, 0.5, 0.65);
  return g;
}

function balloons(tint) {
  const g = new THREE.Group();
  const latex = tinted(tint, { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1, sheen: 0 });
  const r = rng(91);
  add(g, new THREE.CylinderGeometry(0.06, 0.07, 0.08, 20), MAT.gold, 0, 0.04, 0);
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * 0.3;
    const y = 1.55 + r() * 0.6;
    const b = add(g, new THREE.SphereGeometry(0.15, 24, 18), latex, Math.cos(a) * d, y, Math.sin(a) * d);
    b.scale.set(1, 1.18, 1);
    const len = Math.hypot(Math.cos(a) * d, y - 0.08, Math.sin(a) * d);
    const str = add(g, new THREE.CylinderGeometry(0.002, 0.002, len, 4), MAT.cord, Math.cos(a) * d / 2, (y + 0.08) / 2, Math.sin(a) * d / 2);
    str.lookAt(Math.cos(a) * d, y, Math.sin(a) * d);
    str.rotateX(Math.PI / 2);
    str.castShadow = false;
  }
  return g;
}

function giftBoxes(tint) {
  const g = new THREE.Group();
  const paper = tinted(tint, { roughness: 0.5, sheen: 0.3 });
  const boxes = [[0, 0.17, 0, 0.36, 0.34, 0.36, 0.2], [0.05, 0.46, 0.02, 0.26, 0.24, 0.26, -0.3], [0.3, 0.11, 0.2, 0.22, 0.22, 0.22, 0.6]];
  for (const [x, y, z, w, h, d, ry] of boxes) {
    const b = new THREE.Group();
    b.position.set(x, y, z); b.rotation.y = ry;
    add(b, new RoundedBoxGeometry(w, h, d, 2, 0.01), paper);
    add(b, new THREE.BoxGeometry(w + 0.004, h + 0.004, 0.035), MAT.gold);
    add(b, new THREE.BoxGeometry(0.035, h + 0.004, d + 0.004), MAT.gold);
    for (const s of [-1, 1]) add(b, new THREE.TorusGeometry(0.04, 0.012, 8, 20), MAT.gold, s * 0.035, h / 2 + 0.03, 0, 0, 0, s * 0.6);
    g.add(b);
  }
  return g;
}

// -----------------------------------------------------------------------------
// Merge every plain mesh of a piece into one mesh per material (fewer draw calls)
// -----------------------------------------------------------------------------
// =============================================================================
// ENGLISH GARDEN COLLECTION
// Cream stone arches, flower urns, lamp posts, velvet feast tables and photo
// backdrops, styled after lush English-garden weddings (pastel blooms, sage,
// eucalyptus, taper candles, crossback chairs).
// =============================================================================

// Small speckle texture: gives stone and crushed velvet a real surface
const speckleTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#808080'; x.fillRect(0, 0, 256, 256);
  const r = rng(404);
  for (let i = 0; i < 2600; i++) {
    const v = 100 + Math.floor(r() * 60);
    x.fillStyle = `rgba(${v},${v},${v},${0.25 + r() * 0.35})`;
    x.fillRect(r() * 256, r() * 256, 1 + r() * 3, 1 + r() * 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
})();

// Dense boxwood leaves for the hedge wall
const hedgeTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#22391f'; x.fillRect(0, 0, 512, 512);
  const r = rng(808);
  for (let i = 0; i < 14000; i++) {
    const h = 88 + r() * 30, s = 30 + r() * 28, l = 16 + r() * 26;
    x.fillStyle = `hsl(${h},${s}%,${l}%)`;
    x.beginPath();
    x.ellipse(r() * 512, r() * 512, 3 + r() * 3, 1.6 + r() * 1.6, r() * Math.PI, 0, Math.PI * 2);
    x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 2.5);
  return t;
})();

const GMAT = {
  stone: P({ color: 0xeee2cc, roughness: 0.88, bumpMap: speckleTex, bumpScale: 1.4 }),
  whiteStone: P({ color: 0xf5f2ea, roughness: 0.55, clearcoat: 0.2, bumpMap: speckleTex, bumpScale: 0.4 }),
  crossWood: P({ color: 0x7a4a2b, roughness: 0.48, clearcoat: 0.3, clearcoatRoughness: 0.4 }),
  cushion: P({ color: 0xf1e8d6, roughness: 0.9, sheen: 0.7, sheenRoughness: 0.5, sheenColor: 0xffffff }),
  euca: P({ color: 0x8ea596, roughness: 0.7, sheen: 0.5, sheenColor: 0xd5e8da, side: THREE.DoubleSide }),
  ivy: P({ color: 0x35612f, roughness: 0.6, side: THREE.DoubleSide }),
  napkin: P({ color: 0xd9e4ad, roughness: 0.9, sheen: 0.5, sheenColor: 0xffffff }),
  rope: P({ color: 0xd8c7a6, roughness: 0.95 }),
  brass: P({ color: 0xc9a25c, metalness: 1, roughness: 0.36 }),
  hedge: P({ map: hedgeTex, bumpMap: hedgeTex, bumpScale: 4, roughness: 0.9 }),
  bulb: new THREE.MeshBasicMaterial({ color: 0xffd9a0 })
};
GMAT.bulb.toneMapped = false;
GMAT.bulb.color.setRGB(3.4, 2.3, 1.2); // warm glow that gently blooms

// Pastel garden blooms (pink, blush, lilac, butter yellow)
const bloom = (hex) => P({ color: hex, roughness: 0.6, sheen: 0.8, sheenColor: 0xffffff });
const BLOOM = { blush: bloom(0xf2c4cc), pink: bloom(0xdf8fa6), lilac: bloom(0xb9a3d6), butter: bloom(0xf1dc8e) };
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// A lush, mixed garden cluster: the piece's own colour plus lilac and butter-yellow accents
function gardenCluster(g, opt) {
  const { count, size = 0.05, seed = 1 } = opt;
  flowers(g, { accent: MAT.ivoryPetal, accentShare: 0.3, leaves: 0.8, ...opt });
  flowers(g, { ...opt, count: Math.round(count * 0.35), size: size * 0.85, mat: BLOOM.lilac, accent: BLOOM.butter, accentShare: 0.35, leaves: 0.3, seed: seed + 50 });
}

// Trailing ivy that spills down from urns, arches and tables
function vines(g, strands, seed = 1) {
  const r = rng(seed);
  const per = 24;
  const leaves = new THREE.InstancedMesh(LEAF_GEO, GMAT.ivy, strands.length * per);
  let k = 0;
  for (const [x, y, z, len] of strands) {
    const sway = (r() - 0.5) * 0.22;
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push(V3(x + Math.sin(t * 2.4) * sway, y - t * len, z + Math.sin(t * Math.PI) * 0.05));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    add(g, new THREE.TubeGeometry(curve, 16, 0.005, 5), GMAT.ivy);
    for (let i = 0; i < per; i++) {
      const t = i / per;
      _q.setFromEuler(new THREE.Euler(Math.PI + (r() - 0.5) * 1.3, r() * 6.28, (r() - 0.5) * 1.4));
      _m.compose(curve.getPoint(t), _q, _s.setScalar((0.045 + r() * 0.03) * (1 - t * 0.45)));
      leaves.setMatrixAt(k++, _m);
    }
  }
  leaves.castShadow = true;
  leaves.userData.keep = true;
  g.add(leaves);
}

// Table top with softly draped sides (used by the garden tables)
function drapedTop(g, L, W, H, cloth) {
  add(g, new RoundedBoxGeometry(L + 0.06, 0.02, W + 0.06, 2, 0.008), cloth, 0, H, 0);
  const drape = (w) => {
    const geo = new THREE.PlaneGeometry(w, H, Math.round(w * 30), 6);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = (H / 2 - p.getY(i)) / H;
      p.setZ(i, Math.sin(p.getX(i) * 24) * 0.02 * t + t * 0.045);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const side = drape(L + 0.06), end = drape(W + 0.06);
  for (const s of [-1, 1]) {
    add(g, side, cloth, 0, H / 2, s * (W / 2 + 0.03), 0, s > 0 ? 0 : Math.PI);
    add(g, end, cloth, s * (L / 2 + 0.03), H / 2, 0, 0, s * Math.PI / 2);
  }
}

// Crushed velvet in the piece's colour
const velvet = (hex) => tinted(hex, { roughness: 0.6, sheen: 0.9, sheenRoughness: 0.35, sheenColor: 0x9fb386, bumpMap: speckleTex, bumpScale: 0.8 });

// Place setting: rattan-gold charger, plate, standing napkin and a glass
function placeSetting(g, x, z, H) {
  add(g, new THREE.CylinderGeometry(0.165, 0.165, 0.008, 40), GMAT.brass, x, H + 0.015, z);
  add(g, new THREE.CylinderGeometry(0.13, 0.11, 0.014, 40), MAT.porcelain, x, H + 0.026, z);
  add(g, new THREE.ConeGeometry(0.03, 0.16, 8), GMAT.napkin, x, H + 0.113, z);
  add(g, new THREE.CylinderGeometry(0.034, 0.028, 0.11, 20, 1, true), MAT.glass, x + 0.15, H + 0.065, z * 0.55);
}

// Taper candle in a small brass holder
function taper(g, x, z, H, h = 0.32) {
  add(g, new THREE.CylinderGeometry(0.022, 0.032, 0.05, 16), GMAT.brass, x, H + 0.035, z);
  candle(g, x, z, h, 0.011, H + 0.06);
}

function crossbackChair(cushion = GMAT.cushion) {
  const g = new THREE.Group();
  const W = GMAT.crossWood;
  const leg = new THREE.BoxGeometry(0.036, 0.45, 0.036);
  for (const x of [-0.19, 0.19]) add(g, leg, W, x, 0.225, 0.18);
  const back = new THREE.BoxGeometry(0.036, 0.93, 0.036);
  for (const x of [-0.19, 0.19]) add(g, back, W, x, 0.465, -0.19, -0.05);
  add(g, new THREE.BoxGeometry(0.44, 0.04, 0.42), W, 0, 0.45, 0);
  add(g, new THREE.BoxGeometry(0.4, 0.06, 0.026), W, 0, 0.88, -0.212, -0.05);
  add(g, new THREE.BoxGeometry(0.4, 0.03, 0.022), W, 0, 0.53, -0.2, -0.05);
  const xlen = Math.hypot(0.36, 0.32), ang = Math.atan2(0.32, 0.36);
  const xb = new THREE.BoxGeometry(xlen, 0.032, 0.018);
  add(g, xb, W, 0, 0.7, -0.206, -0.05, 0, ang);
  add(g, xb, W, 0, 0.7, -0.206, -0.05, 0, -ang);
  const st = new THREE.BoxGeometry(0.38, 0.02, 0.02);
  add(g, st, W, 0, 0.16, 0.18); add(g, st, W, 0, 0.16, -0.19);
  const ss = new THREE.BoxGeometry(0.02, 0.02, 0.37);
  add(g, ss, W, -0.19, 0.16, 0); add(g, ss, W, 0.19, 0.16, 0);
  add(g, new RoundedBoxGeometry(0.41, 0.05, 0.39, 3, 0.02), cushion, 0, 0.495, 0.005);
  return g;
}

function stoneArch(tint) {
  const g = new THREE.Group();
  const Wd = 2.9, Ht = 3.7, R = 0.95, spring = 2.35, D = 0.45;
  const s = new THREE.Shape();
  s.moveTo(-Wd / 2, 0); s.lineTo(-R, 0); s.lineTo(-R, spring);
  s.absarc(0, spring, R, Math.PI, 0, true);
  s.lineTo(R, 0); s.lineTo(Wd / 2, 0); s.lineTo(Wd / 2, Ht); s.lineTo(-Wd / 2, Ht); s.lineTo(-Wd / 2, 0);
  const frame = new THREE.ExtrudeGeometry(s, { depth: D, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 40 });
  frame.translate(0, 0, -D / 2);
  add(g, frame, GMAT.stone);
  // plinths, imposts, pilasters, keystone and cornice
  for (const x of [-1.2, 1.2]) {
    add(g, new RoundedBoxGeometry(0.62, 0.42, D + 0.14, 2, 0.02), GMAT.stone, x, 0.21, 0);
    add(g, new RoundedBoxGeometry(0.6, 0.1, D + 0.1, 2, 0.02), GMAT.stone, x, spring, 0);
    add(g, new THREE.BoxGeometry(0.34, spring - 0.5, 0.04), GMAT.stone, x, 0.42 + (spring - 0.5) / 2, D / 2 + 0.02);
  }
  add(g, new THREE.BoxGeometry(0.26, 0.38, D + 0.06), GMAT.stone, 0, spring + R - 0.02, 0);
  add(g, new RoundedBoxGeometry(Wd + 0.1, 0.09, D + 0.1, 2, 0.02), GMAT.stone, 0, Ht - 0.02, 0);
  add(g, new RoundedBoxGeometry(Wd + 0.26, 0.16, D + 0.2, 2, 0.03), GMAT.stone, 0, Ht + 0.1, 0);
  // flowers spilling over the top corner and gathered at the feet
  const main = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  gardenCluster(g, {
    shape: 'dome', radius: 0.3, count: 460, size: 0.058, mat: main, seed: 31,
    centers: [V3(-1.3, Ht + 0.18, 0.12), V3(-0.85, Ht + 0.16, 0.16), V3(-1.5, Ht - 0.25, 0.28), V3(-1.2, Ht + 0.2, -0.1),
      V3(1.35, Ht + 0.15, 0.12), V3(-1.45, 0.12, 0.42), V3(-1.05, 0.08, 0.55), V3(-1.75, 0.1, 0.2), V3(1.4, 0.12, 0.42), V3(1.75, 0.1, 0.18)]
  });
  vines(g, [[-1.5, Ht, 0.3, 1.5], [-1.25, Ht, 0.3, 1.0], [-0.95, Ht, 0.3, 0.6], [1.45, Ht, 0.3, 0.8], [-0.7, Ht, 0.28, 0.4]], 33);
  return g;
}

function gardenUrn(tint) {
  const g = new THREE.Group();
  const M = GMAT.whiteStone;
  add(g, new RoundedBoxGeometry(0.46, 0.1, 0.46, 2, 0.015), M, 0, 0.05, 0);
  add(g, new RoundedBoxGeometry(0.4, 0.06, 0.4, 2, 0.01), M, 0, 0.13, 0);
  add(g, new RoundedBoxGeometry(0.32, 0.8, 0.32, 2, 0.01), M, 0, 0.56, 0);
  add(g, new RoundedBoxGeometry(0.4, 0.06, 0.4, 2, 0.01), M, 0, 0.99, 0);
  add(g, new RoundedBoxGeometry(0.46, 0.06, 0.46, 2, 0.015), M, 0, 1.05, 0);
  const prof = [[0.1, 0], [0.11, 0.03], [0.05, 0.06], [0.045, 0.12], [0.09, 0.15], [0.17, 0.22], [0.21, 0.3], [0.225, 0.36], [0.2, 0.37], [0.001, 0.37]].map(([a, b]) => new THREE.Vector2(a, b));
  add(g, new THREE.LatheGeometry(prof, 36), MAT.porcelain, 0, 1.08, 0);
  const main = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  const top = 1.46;
  gardenCluster(g, { shape: 'dome', centers: [V3(0, top, 0), V3(0.12, top - 0.05, 0.1), V3(-0.12, top - 0.04, -0.06)], radius: 0.3, count: 190, size: 0.06, mat: main, seed: 7 });
  // tall lilac spires (delphinium / foxglove feel)
  flowers(g, { shape: 'plane', width: 0.06, height: 0.5, depth: 0.05, centers: [V3(-0.14, top + 0.12, 0.02), V3(0.1, top + 0.15, -0.08), V3(0.02, top + 0.2, 0.1), V3(0.18, top + 0.08, 0.05)], count: 90, size: 0.026, mat: BLOOM.lilac, accent: BLOOM.blush, accentShare: 0.25, leaves: 0.2, seed: 8 });
  vines(g, [[0.2, top - 0.05, 0.12, 0.8], [-0.18, top - 0.02, 0.14, 0.62], [0.06, top - 0.02, -0.22, 0.55], [-0.22, top - 0.05, -0.08, 0.9], [0.24, top - 0.05, -0.12, 0.5]], 9);
  return g;
}

function hydrangeaBed(tint) {
  const g = new THREE.Group();
  const mound = add(g, new THREE.SphereGeometry(0.55, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2), MAT.leaf);
  mound.scale.set(1.2, 0.5, 0.85);
  // leafy skirt
  flowers(g, { shape: 'dome', radius: 0.55, count: 1, leaves: 140, size: 0.06, mat: MAT.leaf, seed: 2 });
  const main = tinted(tint, { roughness: 0.65, sheen: 0.7 });
  const heads = [[0, 0.42, 0.05], [-0.38, 0.32, 0.14], [0.4, 0.33, 0.1], [-0.16, 0.36, -0.24], [0.24, 0.38, -0.2], [-0.62, 0.2, 0.02], [0.64, 0.21, -0.04]];
  flowers(g, { shape: 'ball', centers: heads.map(h => V3(...h)), radius: 0.17, count: 420, size: 0.033, mat: main, accent: BLOOM.blush, accentShare: 0.1, leaves: 0.25, seed: 3 });
  flowers(g, { shape: 'dome', centers: [V3(-0.2, 0.42, 0.2), V3(0.22, 0.44, 0.16), V3(0.48, 0.28, -0.18)], radius: 0.1, count: 22, size: 0.05, mat: BLOOM.pink, accent: BLOOM.butter, accentShare: 0.3, leaves: 0.4, seed: 4 });
  return g;
}

function lampPost(tint) {
  const g = new THREE.Group();
  const metal = tinted(tint, { roughness: 0.4, metalness: 0.55, sheen: 0 });
  const base = [[0.2, 0], [0.2, 0.08], [0.15, 0.13], [0.11, 0.38], [0.075, 0.44], [0.06, 0.5]].map(([a, b]) => new THREE.Vector2(a, b));
  add(g, new THREE.LatheGeometry(base, 8), metal);
  add(g, new THREE.CylinderGeometry(0.042, 0.055, 2.1, 16), metal, 0, 1.55, 0);
  for (const y of [0.95, 1.7, 2.5]) add(g, new THREE.TorusGeometry(0.058, 0.014, 8, 20), metal, 0, y, 0, Math.PI / 2);
  add(g, new THREE.CylinderGeometry(0.075, 0.06, 0.12, 16), metal, 0, 2.62, 0);
  const lantern = (x, y, z) => {
    add(g, new THREE.CylinderGeometry(0.06, 0.07, 0.025, 6), metal, x, y, z);
    add(g, new THREE.CylinderGeometry(0.08, 0.06, 0.2, 6, 1, true), MAT.glass, x, y + 0.11, z);
    const b = add(g, new THREE.SphereGeometry(0.032, 12, 8), GMAT.bulb, x, y + 0.1, z);
    b.scale.y = 1.5; b.castShadow = false;
    add(g, new THREE.ConeGeometry(0.11, 0.1, 6), metal, x, y + 0.26, z);
    add(g, new THREE.SphereGeometry(0.016, 8, 6), metal, x, y + 0.33, z);
  };
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
    const cx = Math.cos(a), cz = Math.sin(a);
    const curve = new THREE.QuadraticBezierCurve3(V3(0, 2.6, 0), V3(cx * 0.34, 2.5, cz * 0.34), V3(cx * 0.36, 2.66, cz * 0.36));
    add(g, new THREE.TubeGeometry(curve, 14, 0.014, 6), metal);
    lantern(cx * 0.36, 2.66, cz * 0.36);
  }
  lantern(0, 2.69, 0);
  return g;
}

// Banquet sizes: 80 cm of table per guest, 1.1 m wide (plates on both sides plus the
// garland and candles down the middle), 75 cm high, chair seats 46–50 cm.
// Tables placed end to end make one long face-to-face feast row.
function gardenFeastTable(tint) {
  const g = new THREE.Group();
  const L = 4.0, W = 1.1, H = 0.75;
  drapedTop(g, L, W, H, velvet(tint));
  // eucalyptus garland down the centre
  const r = rng(91);
  const n = 300;
  const leaf = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 10), GMAT.euca, n);
  for (let i = 0; i < n; i++) {
    const z = (r() + r() + r() - 1.5) * 0.12;
    _q.setFromEuler(new THREE.Euler(-Math.PI / 2 + (r() - 0.5) * 1.6, r() * 6.28, (r() - 0.5) * 0.9, 'YXZ'));
    _m.compose(_p.set((r() - 0.5) * 3.8, H + 0.025 + r() * 0.07, z), _q, _s.setScalar(0.026 + r() * 0.016));
    leaf.setMatrixAt(i, _m);
  }
  leaf.castShadow = true; leaf.receiveShadow = true; leaf.userData.keep = true;
  g.add(leaf);
  flowers(g, { shape: 'dome', centers: [V3(-1.6, H + 0.03, 0.04), V3(-0.8, H + 0.03, -0.05), V3(0.0, H + 0.03, 0.05), V3(0.8, H + 0.03, -0.04), V3(1.6, H + 0.03, 0.03)], radius: 0.12, count: 150, size: 0.042, mat: BLOOM.pink, accent: BLOOM.blush, accentShare: 0.4, leaves: 0.4, seed: 92 });
  for (const x of [-1.2, -0.4, 0.4, 1.2]) taper(g, x, (x > 0 ? 1 : -1) * 0.02, H);
  for (const x of [-1.85, 1.85]) {
    add(g, new THREE.CylinderGeometry(0.05, 0.05, 0.2, 24, 1, true), MAT.glass, x, H + 0.11, 0);
    candle(g, x, 0, 0.12, 0.036, H + 0.012);
  }
  for (let i = 0; i < 10; i++) {
    const s = i < 5 ? 1 : -1;
    const x = -1.6 + (i % 5) * 0.8;
    placeSetting(g, x, s * 0.34, H);
    const ch = crossbackChair();
    ch.position.set(x, 0, s * 0.77);   // seat front just under the table edge, like a pushed-in chair
    ch.rotation.y = s > 0 ? Math.PI : 0;
    g.add(ch);
  }
  return g;
}

// Round table for the parents: 1.6 m across, eight seats, flowers kept low so everyone can see each other
function parentTable(tint) {
  const g = new THREE.Group();
  const R = 0.8, H = 0.75, N = 8;
  g.add(clothDrape(R, H, velvet(tint)));
  for (let i = 0; i < N; i++) {
    const seat = new THREE.Group();
    placeSetting(seat, 0, R - 0.21, H);
    const ch = crossbackChair();
    ch.position.z = R + 0.22;
    ch.rotation.y = Math.PI;
    seat.add(ch);
    seat.rotation.y = ((i + 0.5) / N) * Math.PI * 2;
    g.add(seat);
  }
  gardenCluster(g, { shape: 'dome', centers: [V3(0, H + 0.03, 0), V3(0.13, H + 0.02, 0.08), V3(-0.12, H + 0.02, -0.07)], radius: 0.17, count: 110, size: 0.045, mat: BLOOM.blush, seed: 161 });
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; taper(g, Math.cos(a) * 0.36, Math.sin(a) * 0.36, H, 0.26); }
  return g;
}

// Bride & groom (makan beradab) table: guests see the front (+Z) with its cascade of flowers
function coupleTable(tint) {
  const g = new THREE.Group();
  const L = 2.0, W = 0.8, H = 0.75;
  drapedTop(g, L, W, H, velvet(tint));
  const main = BLOOM.blush;
  flowers(g, { shape: 'plane', width: 2.0, height: 0.3, depth: 0.14, center: V3(0, H - 0.3, W / 2 + 0.07), count: 300, size: 0.05, mat: main, accent: MAT.ivoryPetal, accentShare: 0.3, leaves: 0.9, seed: 101 });
  gardenCluster(g, { shape: 'dome', centers: [V3(-1.0, H - 0.02, 0.36), V3(1.0, H - 0.02, 0.36), V3(-1.08, 0.06, 0.5), V3(1.08, 0.06, 0.5), V3(0, H + 0.02, 0.05)], radius: 0.22, count: 260, size: 0.052, mat: BLOOM.pink, seed: 102 });
  vines(g, [[-0.8, H - 0.05, 0.5, 0.55], [-0.35, H - 0.1, 0.5, 0.4], [0.2, H - 0.08, 0.5, 0.5], [0.7, H - 0.05, 0.5, 0.6]], 103);
  for (const x of [-0.38, 0.38]) placeSetting(g, x, -0.16, H);
  for (const x of [-0.78, 0.78]) taper(g, x, -0.05, H, 0.36);
  // two cream wing chairs behind the table, facing the guests
  for (const x of [-0.4, 0.4]) {
    const c = new THREE.Group();
    add(c, new RoundedBoxGeometry(0.62, 0.16, 0.56, 3, 0.05), GMAT.cushion, 0, 0.42, 0);
    add(c, new RoundedBoxGeometry(0.62, 0.78, 0.14, 3, 0.05), GMAT.cushion, 0, 0.86, -0.24, -0.08);
    for (const s of [-1, 1]) {
      add(c, new RoundedBoxGeometry(0.1, 0.26, 0.5, 3, 0.04), GMAT.cushion, s * 0.31, 0.6, -0.02);
      add(c, new RoundedBoxGeometry(0.1, 0.42, 0.18, 3, 0.04), GMAT.cushion, s * 0.3, 1.02, -0.18, -0.08);
    }
    for (const [lx, lz] of [[-0.26, 0.22], [0.26, 0.22], [-0.26, -0.24], [0.26, -0.24]]) add(c, new THREE.CylinderGeometry(0.02, 0.014, 0.34, 10), GMAT.brass, lx, 0.17, lz);
    c.position.set(x, 0, -0.78);
    g.add(c);
  }
  return g;
}

function gardenBar(tint) {
  const g = new THREE.Group();
  const front = tinted(tint, { roughness: 0.5, sheen: 0, clearcoat: 0.2 });
  add(g, new RoundedBoxGeometry(2.4, 1.0, 0.55, 3, 0.02), front, 0, 0.5, 0);
  for (const x of [-0.78, 0, 0.78]) add(g, new RoundedBoxGeometry(0.66, 0.7, 0.02, 2, 0.008), GMAT.whiteStone, x, 0.47, 0.28);
  add(g, new RoundedBoxGeometry(2.52, 0.05, 0.66, 2, 0.01), MAT.porcelain, 0, 1.025, 0.02);
  flowers(g, { shape: 'plane', width: 2.4, height: 0.2, depth: 0.12, center: V3(0, 0.84, 0.33), count: 200, size: 0.045, mat: BLOOM.blush, accent: MAT.ivoryPetal, accentShare: 0.35, leaves: 1.2, seed: 111 });
  // lemonade dispensers on brass stands
  const drinks = [[-0.7, 0xf4a7b6], [-0.3, 0xf3d77a]];
  for (const [x, col] of drinks) {
    add(g, new THREE.CylinderGeometry(0.09, 0.11, 0.1, 20), GMAT.brass, x, 1.1, -0.08);
    add(g, new THREE.CylinderGeometry(0.105, 0.105, 0.3, 24, 1, true), MAT.glass, x, 1.3, -0.08);
    add(g, new THREE.CylinderGeometry(0.098, 0.098, 0.22, 24), P({ color: col, roughness: 0.15, transparent: true, opacity: 0.82, clearcoat: 0.6 }), x, 1.27, -0.08);
    add(g, new THREE.CylinderGeometry(0.11, 0.11, 0.02, 24), GMAT.brass, x, 1.46, -0.08);
  }
  for (let i = 0; i < 8; i++) add(g, new THREE.CylinderGeometry(0.034, 0.028, 0.11, 18, 1, true), MAT.glass, 0.15 + (i % 4) * 0.13, 1.105, -0.1 + Math.floor(i / 4) * 0.14);
  flowers(g, { shape: 'dome', center: V3(0.92, 1.06, -0.05), radius: 0.12, count: 36, size: 0.04, mat: BLOOM.pink, accent: BLOOM.lilac, accentShare: 0.3, leaves: 0.8, seed: 112 });
  return g;
}

function hedgeWall(tint) {
  const g = new THREE.Group();
  add(g, new RoundedBoxGeometry(3.3, 0.3, 0.42, 2, 0.02), GMAT.whiteStone, 0, 0.15, 0);
  add(g, new RoundedBoxGeometry(3.2, 2.6, 0.28, 4, 0.05), GMAT.hedge, 0, 1.6, 0);
  // neon script sign (colour = the piece's colour)
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 320;
  const x = c.getContext('2d');
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `italic 600 132px ${signFontReady ? '"Cormorant Garamond"' : 'Georgia'}, serif`;
  x.shadowColor = 'rgba(255,255,255,0.9)'; x.shadowBlur = 26;
  x.fillStyle = '#ffffff';
  x.fillText('happily ever after', 512, 160);
  x.shadowBlur = 8; x.fillText('happily ever after', 512, 160);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const neon = new THREE.MeshBasicMaterial({ map: tex, color: tint, transparent: true, depthWrite: false, toneMapped: false });
  neon.userData.tint = true;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.78), neon);
  sign.position.set(0, 1.95, 0.16);
  sign.userData.keep = true;
  g.add(sign);
  gardenCluster(g, {
    shape: 'dome', radius: 0.3, count: 420, size: 0.058, mat: BLOOM.blush, seed: 121,
    centers: [V3(-1.45, 0.35, 0.22), V3(-1.1, 0.3, 0.3), V3(-1.6, 0.75, 0.2), V3(-1.2, 0.6, 0.24), V3(1.45, 2.85, 0.18), V3(1.15, 2.95, 0.16), V3(1.6, 2.5, 0.18), V3(1.55, 0.3, 0.24)]
  });
  vines(g, [[1.5, 2.9, 0.2, 1.1], [1.25, 2.95, 0.2, 0.7], [1.0, 2.95, 0.18, 0.45]], 122);
  return g;
}

function floralSwing(tint) {
  const g = new THREE.Group();
  const M = GMAT.whiteStone;
  for (const s of [-1, 1]) {
    add(g, new RoundedBoxGeometry(0.12, 2.72, 0.12, 2, 0.02), M, s * 1.05, 1.36, 0);
    add(g, new RoundedBoxGeometry(0.16, 0.07, 0.9, 2, 0.02), M, s * 1.05, 0.035, 0);
  }
  add(g, new RoundedBoxGeometry(2.36, 0.13, 0.15, 2, 0.02), M, 0, 2.78, 0);
  add(g, new RoundedBoxGeometry(0.92, 0.05, 0.42, 2, 0.015), MAT.lightWood, 0, 0.55, 0);
  add(g, new RoundedBoxGeometry(0.86, 0.06, 0.38, 3, 0.025), GMAT.cushion, 0, 0.6, 0);
  for (const s of [-1, 1]) add(g, new THREE.CylinderGeometry(0.011, 0.011, 2.16, 8), GMAT.rope, s * 0.42, 1.64, 0);
  const main = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  flowers(g, { shape: 'plane', width: 0.1, height: 2.1, depth: 0.12, centers: [V3(-0.42, 0.6, 0), V3(0.42, 0.6, 0)], count: 360, size: 0.04, mat: main, accent: MAT.ivoryPetal, accentShare: 0.3, leaves: 0.8, seed: 131 });
  gardenCluster(g, {
    shape: 'dome', radius: 0.26, count: 300, size: 0.055, mat: main, seed: 132,
    centers: [V3(-1.0, 2.86, 0.06), V3(-0.62, 2.88, 0.06), V3(-1.08, 2.55, 0.1), V3(0.95, 2.86, 0.06), V3(-1.05, 0.12, 0.3), V3(1.05, 0.12, 0.3), V3(1.2, 0.1, 0.05)]
  });
  vines(g, [[-0.95, 2.78, 0.12, 0.9], [-0.6, 2.78, 0.12, 0.55], [0.95, 2.78, 0.12, 0.6], [-1.15, 2.78, 0.1, 1.2]], 133);
  return g;
}

function roundRug(tint) {
  const g = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 512, 512);
  x.strokeStyle = 'rgba(80,90,60,0.35)';
  for (const [r, w] of [[236, 14], [212, 3], [150, 2], [70, 2]]) { x.lineWidth = w; x.beginPath(); x.arc(256, 256, r, 0, Math.PI * 2); x.stroke(); }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    x.beginPath(); x.ellipse(256 + Math.cos(a) * 182, 256 + Math.sin(a) * 182, 14, 6, a, 0, Math.PI * 2); x.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = tinted(tint, { map: tex, roughness: 0.95, sheen: 0.6 });
  const rug = add(g, new THREE.CircleGeometry(1.5, 64), m, 0, 0.006, 0, -Math.PI / 2);
  rug.castShadow = false;
  return g;
}


// Wisteria: long, soft cascades of tiny blooms hanging straight down
function wisteria(g, tops, len, seed, count = 520) {
  flowers(g, { shape: 'plane', width: 0.07, height: len, depth: 0.07, centers: tops.map(([x, y, z]) => V3(x, y - len, z)), count, size: 0.018, mat: BLOOM.lilac, accent: MAT.ivoryPetal, accentShare: 0.35, leaves: 0.15, seed, low: true, shadows: false });
}

// Hanging flower cloud: a soft ball of blooms with wisteria falling beneath (hangs from the ceiling)
function floralCloud(tint) {
  const g = new THREE.Group();
  const drop = 1.5;                       // wisteria length under the cloud
  const cy = drop + 0.45;
  add(g, new THREE.CylinderGeometry(0.006, 0.006, 0.8, 4), MAT.cord, 0, cy + 0.6, 0);
  const main = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  flowers(g, { shape: 'ball', centers: [V3(0, cy, 0), V3(0.35, cy - 0.05, 0.1), V3(-0.33, cy - 0.04, -0.08), V3(0.05, cy + 0.08, 0.3), V3(-0.05, cy - 0.06, -0.32)], radius: 0.36, count: 420, size: 0.058, mat: main, accent: MAT.ivoryPetal, accentShare: 0.3, leaves: 0.55, seed: 141, low: true, shadows: false });
  const r = rng(142);
  const tops = [];
  for (let i = 0; i < 14; i++) {
    const a = r() * Math.PI * 2, rr = 0.15 + r() * 0.42;
    tops.push([Math.cos(a) * rr, cy - 0.25 + r() * 0.12 - (r() * 0.5), Math.sin(a) * rr]);
  }
  wisteria(g, tops, drop - 0.2, 143, 520);
  vines(g, [[0.4, cy - 0.2, 0.1, 0.9], [-0.35, cy - 0.2, -0.1, 1.1], [0.05, cy - 0.25, 0.4, 0.8]], 144);
  return g;
}

// Slim ivory arch that spans the aisle; repeated, they form a flower tunnel
function floralAisleArch(tint) {
  const g = new THREE.Group();
  const R = 1.8, post = 1.5;
  const pts = [];
  pts.push(V3(-R, 0, 0), V3(-R, post, 0));
  for (let i = 1; i < 24; i++) { const a = Math.PI - (i / 24) * Math.PI; pts.push(V3(Math.cos(a) * R, post + Math.sin(a) * R, 0)); }
  pts.push(V3(R, post, 0), V3(R, 0, 0));
  const path = new THREE.CurvePath();
  for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
  add(g, new THREE.TubeGeometry(path, 120, 0.028, 8), GMAT.whiteStone);
  for (const s of [-1, 1]) add(g, new THREE.CylinderGeometry(0.09, 0.11, 0.05, 16), GMAT.whiteStone, s * R, 0.025, 0);
  const main = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  const c = V3(0, post, 0);
  flowers(g, { shape: 'arc', center: c, radius: R, arcFrom: 0.55, arcTo: 2.6, depth: 0.3, count: 320, size: 0.057, mat: main, accent: MAT.ivoryPetal, accentShare: 0.3, leaves: 0.8, seed: 151, shadows: false });
  // soft wisteria falling from the crown
  const tops = [];
  for (let i = 0; i < 9; i++) { const a = 0.75 + (i / 8) * 1.65; tops.push([Math.cos(a) * R, post + Math.sin(a) * R - 0.08, (i % 2 ? 0.08 : -0.08)]); }
  wisteria(g, tops, 0.75, 152, 300);
  flowers(g, { shape: 'dome', centers: [V3(-R, 0.05, 0.12), V3(-R - 0.15, 0.05, -0.1), V3(R, 0.05, 0.12), V3(R + 0.15, 0.05, -0.1)], radius: 0.22, count: 120, size: 0.05, mat: main, accent: BLOOM.lilac, accentShare: 0.3, leaves: 0.9, seed: 153 });
  return g;
}

// Soft fabric for the long side walls: a sheer pleated panel, two tied-back curtains in the piece's
// colour, and a flower garland along the top. Stands with its back to the wall (3 m wide, 5.2 m high).
function wallDrape(tint) {
  const g = new THREE.Group();
  const W = 3, H = 5.2;
  const sheer = new THREE.PlaneGeometry(W, H, 72, 1), p = sheer.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, 0.05 + Math.sin(p.getX(i) * 26) * 0.03);
  sheer.computeVertexNormals();
  add(g, sheer, P({ color: 0xf6f0e4, roughness: 0.9, side: THREE.DoubleSide }), 0, H / 2, 0).castShadow = false;
  const cloth = tinted(tint, { roughness: 0.8, sheen: 0.6, side: THREE.DoubleSide });
  const tie = 2.0;
  for (const s of [-1, 1]) {
    const geo = new THREE.PlaneGeometry(1, H, 24, 10), q = geo.attributes.position;
    for (let i = 0; i < q.count; i++) {
      const u = q.getX(i) + 0.5, y = q.getY(i) + H / 2;          // u: 0 at the outer edge … 1 towards the middle
      const k = y > tie ? Math.pow((y - tie) / (H - tie), 1.6) : 0.12 * (1 - y / tie);
      const w = 0.3 + k * (W / 2 - 0.3);
      q.setXYZ(i, s * (W / 2 - u * w), y, 0.13 + Math.sin(u * 34) * 0.035);
    }
    geo.computeVertexNormals();
    add(g, geo, cloth).castShadow = false;
    add(g, new THREE.TorusGeometry(0.17, 0.025, 8, 20), GMAT.brass, s * (W / 2 - 0.15), tie, 0.13, Math.PI / 2).scale.set(1, 0.6, 1);
  }
  add(g, new THREE.CylinderGeometry(0.03, 0.03, W + 0.2, 12), GMAT.brass, 0, H, 0.1, 0, 0, Math.PI / 2);
  // garland: two swags that meet in the middle, fuller at the corners
  const swag = [], knots = [V3(-W / 2, H, 0.2), V3(0, H, 0.2), V3(W / 2, H, 0.2)];
  for (let i = 0; i <= 20; i++) { const t = i / 20; swag.push(V3((t - 0.5) * W, H - Math.abs(Math.sin(t * Math.PI * 2)) * 0.5, 0.22)); }
  gardenCluster(g, { shape: 'ball', centers: swag, radius: 0.12, count: 230, size: 0.066, mat: BLOOM.blush, seed: 181, low: true, shadows: false });
  gardenCluster(g, { shape: 'ball', centers: knots, radius: 0.25, count: 130, size: 0.075, mat: BLOOM.pink, seed: 182, low: true, shadows: false });
  gardenCluster(g, { shape: 'ball', centers: [V3(-W / 2 + 0.15, tie, 0.2), V3(W / 2 - 0.15, tie, 0.2)], radius: 0.15, count: 60, size: 0.06, mat: BLOOM.blush, seed: 183, low: true, shadows: false });
  wisteria(g, [[-W / 2, H - 0.2, 0.22], [-W / 2 + 0.14, H - 0.2, 0.22], [0, H - 0.2, 0.22], [W / 2 - 0.14, H - 0.2, 0.22], [W / 2, H - 0.2, 0.22]], 0.8, 184, 150);
  return g;
}

// Grand arch across the walkway: flowers from the floor, over the top and back down, with a bed of blooms round each foot.
// 4.2 m wide inside the frame, so the whole 3 m aisle stays clear to walk through.
function flowerGate(tint) {
  const g = new THREE.Group();
  const R = 2.1, post = 2.1;
  const pts = [V3(-R, 0, 0), V3(-R, post, 0)];
  for (let i = 1; i < 24; i++) { const a = Math.PI - (i / 24) * Math.PI; pts.push(V3(Math.cos(a) * R, post + Math.sin(a) * R, 0)); }
  pts.push(V3(R, post, 0), V3(R, 0, 0));
  const path = new THREE.CurvePath();
  for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
  add(g, new THREE.TubeGeometry(path, 120, 0.05, 8), GMAT.whiteStone);
  const main = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  // the garland: thick all the way round, a little fuller at the top
  const along = [];
  for (let i = 0; i <= 46; i++) along.push(path.getPointAt(i / 46));
  gardenCluster(g, { shape: 'ball', centers: along, radius: 0.15, count: 820, size: 0.08, mat: main, seed: 171 });
  const crown = [];
  for (let i = 0; i < 9; i++) { const a = 0.8 + (i / 8) * 1.54; crown.push(V3(Math.cos(a) * R, post + Math.sin(a) * R + 0.06, 0)); }
  gardenCluster(g, { shape: 'ball', centers: crown, radius: 0.22, count: 260, size: 0.085, mat: BLOOM.pink, seed: 172 });
  // wisteria at the shoulders only: nothing hangs over the middle of the walkway
  const tops = [];
  for (const a of [0.5, 0.68, 0.86, 1.04]) for (const s of [-1, 1]) tops.push([s * Math.cos(a) * R, post + Math.sin(a) * R - 0.1, s * 0.06]);
  wisteria(g, tops, 0.6, 173, 260);
  // flowers gathered round each foot, outside the walkway
  const feet = [];
  for (const s of [-1, 1]) for (const [x, z, y] of [[0, 0.3, 0.05], [0.05, -0.3, 0.05], [0.32, 0.12, 0.05], [0.3, -0.16, 0.05], [0.08, 0, 0.25]]) feet.push(V3(s * (R + x), y, z));
  gardenCluster(g, { shape: 'dome', centers: feet, radius: 0.27, count: 420, size: 0.07, mat: main, seed: 174 });
  return g;
}

// Flower roof that joins two walkway arches: it follows the curve down to about 3.1 m, with flower strands
// hanging inside. Nothing comes lower than 2.5 m, so guests on both sides still see across the aisle. 3.84 m long, the distance between two arches.
function flowerRoof(tint) {
  const g = new THREE.Group();
  const R = 2.1, post = 2.1, LEN = 3.84, EDGE = 0.5;          // same curve as flowerGate; EDGE: angle where the flowers stop
  const at = (a, z, lift = 0) => V3(Math.cos(a) * (R + lift), post + Math.sin(a) * (R + lift), z);
  // slim rails the flowers are tied to
  for (let i = 0; i < 5; i++) {
    const p = at(EDGE + 0.08 + (i / 4) * (Math.PI - 2 * EDGE - 0.16), 0);
    add(g, new THREE.CylinderGeometry(0.018, 0.018, LEN, 6), GMAT.whiteStone, p.x, p.y, 0, Math.PI / 2).castShadow = false;
  }
  const main = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  const rows = (from, to, across, along) => {
    const out = [];
    for (let i = 0; i < across; i++) for (let k = 0; k < along; k++) out.push(at(from + (i / (across - 1)) * (to - from), ((k + 0.5 + (i % 2 ? 0.25 : -0.25)) / along - 0.5) * LEN));
    return out;
  };
  // full along the top, looser towards both edges
  gardenCluster(g, { shape: 'ball', centers: rows(1.08, Math.PI - 1.08, 7, 13), radius: 0.15, count: 420, size: 0.085, mat: main, seed: 181, shadows: false });
  gardenCluster(g, { shape: 'ball', centers: [...rows(EDGE, 1.1, 4, 12), ...rows(Math.PI - 1.1, Math.PI - EDGE, 4, 12)], radius: 0.14, count: 460, size: 0.075, mat: BLOOM.pink, seed: 182, shadows: false });
  // strands of blossom hanging inside, in three lengths: longest over the middle, short at the edges
  const r = rng(183), strands = [[], [], []];
  for (let i = 0; i < 9; i++) for (let k = 0; k < 7; k++) {
    const a = EDGE + 0.08 + (i / 8) * (Math.PI - 2 * EDGE - 0.16);
    const p = at(a + (r() - 0.5) * 0.1, ((k + 0.2 + r() * 0.6) / 7 - 0.5) * LEN, -0.08);
    const room = p.y - 2.5;                                     // how far it may fall
    const n = room > 1.35 ? [1, 2, 2][Math.floor(r() * 3)] : room > 1.0 ? [0, 1, 1][Math.floor(r() * 3)] : 0;
    strands[n].push(p);
  }
  [0.5, 0.9, 1.25].forEach((len, n) => {
    if (!strands[n].length) return;
    const opt = { shape: 'plane', width: 0.1, height: len, depth: 0.12, centers: strands[n].map(p => V3(p.x, p.y - len, p.z)), low: true, shadows: false };
    flowers(g, { ...opt, count: Math.round(strands[n].length * len * 26), size: 0.034, mat: main, accent: MAT.ivoryPetal, accentShare: 0.4, leaves: 0.35, seed: 184 + n });
    flowers(g, { ...opt, count: Math.round(strands[n].length * len * 14), size: 0.026, mat: BLOOM.lilac, accent: BLOOM.pink, accentShare: 0.3, leaves: 0, seed: 190 + n });
  });
  return g;
}

// ---------------------------------------------------------------------------
// Event helpers: signs drawn on a canvas (neon or printed)
// ---------------------------------------------------------------------------
function signPlane(w, h, draw, { neon = false, tint = 0xffffff, px = 420 } = {}) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * px); c.height = Math.round(h * px);
  const x = c.getContext('2d');
  x.textAlign = 'center'; x.textBaseline = 'middle';
  draw(x, c.width, c.height, signFontReady ? '"Cormorant Garamond"' : 'Georgia');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mat = neon
    ? new THREE.MeshBasicMaterial({ map: tex, color: tint, transparent: true, depthWrite: false, toneMapped: false })
    : P({ map: tex, roughness: 0.7 });
  if (neon) mat.userData.tint = true;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.userData.keep = true;
  return m;
}
const neonText = (text, size, font = 'italic 600') => (x, w, h, f) => {
  x.font = `${font} ${size}px ${f}, serif`;
  x.shadowColor = 'rgba(255,255,255,0.9)'; x.shadowBlur = 24; x.fillStyle = '#fff';
  x.fillText(text, w / 2, h / 2); x.shadowBlur = 6; x.fillText(text, w / 2, h / 2);
};
const MIRROR = P({ color: 0xe9eef2, metalness: 1, roughness: 0.04 });

// Large portable air cooler on wheels (the kind hired for halls): 1.1 × 0.75 × 1.9 m
function portableAircon(tint) {
  const g = new THREE.Group();
  const body = tinted(tint, { roughness: 0.4, sheen: 0, clearcoat: 0.4 });
  add(g, new RoundedBoxGeometry(1.1, 1.78, 0.75, 4, 0.06), body, 0, 1.0, 0);
  // honeycomb cooling pad (lower front) and louvres (upper front)
  add(g, new RoundedBoxGeometry(0.92, 0.62, 0.02, 2, 0.01), MAT.grille, 0, 0.55, 0.38);
  add(g, new RoundedBoxGeometry(0.92, 0.72, 0.02, 2, 0.01), MAT.blackMatte, 0, 1.36, 0.38);
  const slat = new RoundedBoxGeometry(0.88, 0.035, 0.07, 1, 0.01);
  for (let i = 0; i < 9; i++) add(g, slat, body, 0, 1.06 + i * 0.075, 0.4, -0.45);
  // control panel with a small blue display
  add(g, new RoundedBoxGeometry(0.4, 0.1, 0.03, 2, 0.01), MAT.blackGloss, 0, 1.82, 0.37);
  add(g, new THREE.PlaneGeometry(0.12, 0.04), new THREE.MeshBasicMaterial({ color: 0x6fd0ff, toneMapped: false }), -0.08, 1.82, 0.388);
  // water tank window, side handles, casters
  add(g, new RoundedBoxGeometry(0.02, 0.22, 0.4, 2, 0.01), MAT.acrylic, 0.555, 0.35, 0);
  for (const s of [-1, 1]) add(g, new RoundedBoxGeometry(0.04, 0.05, 0.3, 2, 0.015), MAT.blackMatte, s * 0.57, 1.6, 0);
  for (const [x, z] of [[-0.45, -0.3], [0.45, -0.3], [-0.45, 0.3], [0.45, 0.3]]) {
    add(g, new THREE.CylinderGeometry(0.05, 0.05, 0.04, 16), MAT.blackMatte, x, 0.05, z, 0, 0, Math.PI / 2);
    add(g, new THREE.BoxGeometry(0.05, 0.06, 0.06), MAT.silver, x, 0.1, z);
  }
  return g;
}

// OOTD spot: arched backdrop with a neon sign, a round posing podium and a full-length mirror
function ootdSpot(tint) {
  const g = new THREE.Group();
  const panel = tinted(tint, { roughness: 0.75, sheen: 0.3 });
  const W = 2.4, Hs = 2.0, R = W / 2;
  const sh = new THREE.Shape();
  sh.moveTo(-R, 0); sh.lineTo(-R, Hs); sh.absarc(0, Hs, R, Math.PI, 0, true); sh.lineTo(R, 0); sh.lineTo(-R, 0);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 32 });
  add(g, geo, panel, 0, 0.08, -0.05);
  add(g, new RoundedBoxGeometry(2.6, 0.08, 0.4, 2, 0.02), GMAT.whiteStone, 0, 0.04, 0);
  const sign = signPlane(1.7, 0.6, neonText('#OOTD', 190, '600'), { neon: true, tint: 0xffffff });
  sign.position.set(0, 2.35, 0.08); g.add(sign);
  const sub = signPlane(1.6, 0.25, neonText('outfit of the day', 64), { neon: true, tint: 0xfff0f3 });
  sub.position.set(0, 1.95, 0.08); g.add(sub);
  // round podium to stand on
  add(g, new THREE.CylinderGeometry(0.7, 0.72, 0.15, 48), GMAT.whiteStone, 0, 0.075, 0.95);
  add(g, new THREE.TorusGeometry(0.71, 0.012, 8, 64), GMAT.brass, 0, 0.15, 0.95, Math.PI / 2);
  // flowers framing the arch
  gardenCluster(g, {
    shape: 'dome', radius: 0.3, count: 520, size: 0.058, mat: BLOOM.blush, seed: 161,
    centers: [V3(-1.2, 0.3, 0.15), V3(-1.4, 0.65, 0.05), V3(-1.25, 1.0, 0.1), V3(-0.95, 0.2, 0.3), V3(0.75, 3.05, 0.12), V3(1.05, 2.8, 0.12), V3(0.4, 3.18, 0.12), V3(1.25, 0.25, 0.2)]
  });
  vines(g, [[0.9, 3.0, 0.16, 0.9], [1.15, 2.75, 0.16, 1.1], [-1.25, 1.1, 0.14, 0.6]], 162);
  // full-length gold mirror on a stand, angled towards the podium
  const mir = new THREE.Group();
  add(mir, new RoundedBoxGeometry(0.62, 1.7, 0.03, 3, 0.01), MIRROR, 0, 0.98, 0.02);
  for (const s of [-1, 1]) add(mir, new RoundedBoxGeometry(0.05, 1.8, 0.05, 2, 0.015), GMAT.brass, s * 0.335, 0.98, 0);
  for (const y of [0.08, 1.88]) add(mir, new RoundedBoxGeometry(0.72, 0.05, 0.05, 2, 0.015), GMAT.brass, 0, y, 0);
  add(mir, new THREE.CylinderGeometry(0.012, 0.012, 1.4, 8), GMAT.brass, 0, 0.62, -0.32, 0.45);
  mir.position.set(1.85, 0, 0.75); mir.rotation.y = -0.6;
  g.add(mir);
  return g;
}

// Floral photobooth: open booth with a flower wall, sheer side drapes, a sign,
// and a camera with a ring light in front
function photoBooth(tint) {
  const g = new THREE.Group();
  const main = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  const Wd = 2.6, D = 2.0, Ht = 2.5;
  add(g, new RoundedBoxGeometry(Wd, 0.08, D, 2, 0.02), GMAT.whiteStone, 0, 0.04, 0);
  for (const [x, z] of [[-Wd / 2, -D / 2], [Wd / 2, -D / 2], [-Wd / 2, D / 2], [Wd / 2, D / 2]]) add(g, new RoundedBoxGeometry(0.08, Ht, 0.08, 2, 0.02), GMAT.whiteStone, x, Ht / 2 + 0.08, z);
  for (const z of [-D / 2, D / 2]) add(g, new RoundedBoxGeometry(Wd + 0.08, 0.1, 0.08, 2, 0.02), GMAT.whiteStone, 0, Ht + 0.1, z);
  for (const x of [-Wd / 2, Wd / 2]) add(g, new RoundedBoxGeometry(0.08, 0.1, D, 2, 0.02), GMAT.whiteStone, x, Ht + 0.1, 0);
  // flower wall at the back
  add(g, new RoundedBoxGeometry(Wd - 0.1, Ht - 0.1, 0.06, 2, 0.02), tinted(0xf7efe6, { roughness: 0.9 }), 0, Ht / 2 + 0.1, -D / 2 + 0.02);
  flowers(g, { shape: 'plane', width: Wd - 0.2, height: Ht - 0.3, depth: 0.1, center: V3(0, Ht / 2 + 0.12, -D / 2 + 0.1), count: 1400, size: 0.06, mat: main, accent: MAT.ivoryPetal, accentShare: 0.35, leaves: 0.3, seed: 171 });
  // sheer drapes on both sides
  const drape = new THREE.PlaneGeometry(D, Ht, 40, 4);
  const p = drape.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 14) * 0.04);
  drape.computeVertexNormals();
  const sheer = P({ color: 0xfbf7ef, roughness: 0.9, transparent: true, opacity: 0.75, side: THREE.DoubleSide, sheen: 0.6, sheenColor: 0xffffff });
  for (const s of [-1, 1]) add(g, drape, sheer, s * (Wd / 2 + 0.02), Ht / 2 + 0.08, 0, 0, Math.PI / 2);
  // header sign
  add(g, new RoundedBoxGeometry(1.6, 0.36, 0.05, 2, 0.02), GMAT.whiteStone, 0, Ht + 0.38, D / 2);
  const sign = signPlane(1.5, 0.3, (x, w, h, f) => { x.fillStyle = '#7a5f45'; x.font = `600 80px ${f}, serif`; x.fillText('PHOTO BOOTH', w / 2, h / 2 + 4); });
  sign.position.set(0, Ht + 0.38, D / 2 + 0.03); g.add(sign);
  gardenCluster(g, { shape: 'dome', radius: 0.22, count: 260, size: 0.052, mat: main, seed: 172, centers: [V3(-0.95, Ht + 0.2, D / 2 + 0.06), V3(0.95, Ht + 0.2, D / 2 + 0.06), V3(-1.3, 0.15, D / 2 + 0.1)] });
  // camera on a tripod with a ring light, 2.2 m in front
  const cam = new THREE.Group();
  for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; add(cam, new THREE.CylinderGeometry(0.012, 0.012, 1.45, 6), MAT.blackMatte, Math.sin(a) * 0.17, 0.7, Math.cos(a) * 0.17, Math.cos(a) * 0.24, 0, -Math.sin(a) * 0.24); }
  add(cam, new THREE.CylinderGeometry(0.014, 0.014, 0.3, 6), MAT.blackMatte, 0, 1.5, 0);
  add(cam, new RoundedBoxGeometry(0.16, 0.11, 0.09, 2, 0.015), MAT.blackGloss, 0, 1.62, 0);
  add(cam, new THREE.CylinderGeometry(0.04, 0.04, 0.09, 20), MAT.blackGloss, 0, 1.62, -0.08, Math.PI / 2);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.022, 10, 48), new THREE.MeshBasicMaterial({ color: 0xfff6e8, toneMapped: false }));
  ring.position.set(0, 1.62, -0.05); ring.userData.keep = true; cam.add(ring);
  cam.position.set(0, 0, D / 2 + 1.9); cam.rotation.y = Math.PI;
  g.add(cam);
  // props basket
  add(g, new THREE.CylinderGeometry(0.22, 0.18, 0.28, 20), GMAT.rope, 1.05, 0.22, D / 2 + 0.55);
  for (let i = 0; i < 6; i++) add(g, new THREE.CylinderGeometry(0.008, 0.008, 0.45, 5), MAT.gold, 1.0 + (i % 3) * 0.05, 0.5, D / 2 + 0.5 + Math.floor(i / 3) * 0.08, 0.15 * (i % 2 ? 1 : -1));
  return g;
}

// Guest check-in desk: guestbook, flowers, a sign, two usher chairs and a "find your seat" board
function checkInDesk(tint) {
  const g = new THREE.Group();
  const L = 2.0, W = 0.65, H = 0.75;
  drapedTop(g, L, W, H, MAT.linen);
  const main = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  flowers(g, { shape: 'plane', width: 2.0, height: 0.22, depth: 0.1, center: V3(0, H - 0.2, W / 2 + 0.06), count: 220, size: 0.048, mat: BLOOM.blush, accent: MAT.ivoryPetal, accentShare: 0.3, leaves: 1.0, seed: 181 });
  gardenCluster(g, { shape: 'dome', centers: [V3(-0.75, H + 0.02, -0.05)], radius: 0.16, count: 120, size: 0.045, mat: BLOOM.pink, seed: 182 });
  // open guestbook and pen
  for (const s of [-1, 1]) add(g, new RoundedBoxGeometry(0.22, 0.02, 0.3, 1, 0.005), MAT.porcelain, s * 0.115, H + 0.02, 0.08, 0, 0, s * -0.06);
  add(g, new THREE.CylinderGeometry(0.005, 0.005, 0.15, 6), MAT.gold, 0.3, H + 0.02, 0.1, 0, 0.5, Math.PI / 2);
  // small acrylic "please sign in" sign
  add(g, new RoundedBoxGeometry(0.3, 0.22, 0.012, 1, 0.004), MAT.acrylic, 0.55, H + 0.13, 0.05);
  const s1 = signPlane(0.28, 0.2, (x, w, h, f) => { x.fillStyle = '#6b5a3c'; x.font = `italic 600 30px ${f}, serif`; x.fillText('Please', w / 2, h / 2 - 16); x.fillText('sign in', w / 2, h / 2 + 18); });
  s1.position.set(0.55, H + 0.13, 0.058); g.add(s1);
  taper(g, 0.85, -0.12, H); taper(g, 0.72, -0.18, H, 0.26);
  // usher chairs behind
  for (const x of [-0.45, 0.45]) { const c = crossbackChair(); c.position.set(x, 0, -0.68); g.add(c); }
  // seating chart on an easel
  const ez = new THREE.Group();
  const leg = new THREE.CylinderGeometry(0.016, 0.02, 1.9, 8);
  add(ez, leg, MAT.wood, -0.38, 0.93, 0.08, -0.12, 0, 0.06); add(ez, leg, MAT.wood, 0.38, 0.93, 0.08, -0.12, 0, -0.06); add(ez, leg, MAT.wood, 0, 0.9, -0.26, 0.24);
  add(ez, new THREE.BoxGeometry(0.9, 0.03, 0.06), MAT.wood, 0, 0.7, 0.14, -0.12);
  const board = signPlane(0.84, 1.1, (x, w, h, f) => {
    x.fillStyle = '#fbf7ef'; x.fillRect(0, 0, w, h);
    x.strokeStyle = '#c9a24b'; x.lineWidth = 8; x.strokeRect(14, 14, w - 28, h - 28);
    x.fillStyle = '#6b5a3c'; x.font = `italic 600 64px ${f}, serif`; x.fillText('Find your seat', w / 2, 90);
    x.font = `500 22px ${f}, serif`;
    for (let c = 0; c < 2; c++) for (let r = 0; r < 3; r++) {
      const cx = w * (c ? 0.72 : 0.28), cy = 180 + r * 120;
      x.fillText(`TABLE ${c * 3 + r + 1}`, cx, cy);
      x.fillStyle = 'rgba(107,90,60,0.45)';
      for (let k = 0; k < 4; k++) x.fillRect(cx - 60, cy + 18 + k * 16, 120, 4);
      x.fillStyle = '#6b5a3c';
    }
  }, { px: 400 });
  board.material.side = THREE.DoubleSide;
  board.position.set(0, 1.28, 0.13); board.rotation.x = -0.12; ez.add(board);
  gardenCluster(ez, { shape: 'dome', centers: [V3(-0.38, 1.82, 0.12), V3(0.36, 0.76, 0.18)], radius: 0.13, count: 120, size: 0.042, mat: main, seed: 183 });
  ez.position.set(1.65, 0, 0.1); ez.rotation.y = -0.25;
  g.add(ez);
  return g;
}

// Activity corner: a white wishing tree with hanging cards, a polaroid guestbook wall and a card table
function wishTree(tint) {
  const g = new THREE.Group();
  const main = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  // planter
  add(g, new THREE.CylinderGeometry(0.32, 0.26, 0.5, 32), GMAT.whiteStone, 0, 0.25, 0);
  // branches
  const r = rng(191);
  const tips = [];
  const branch = (from, dir, len, depth) => {
    const to = from.clone().addScaledVector(dir, len);
    const geo = new THREE.TubeGeometry(new THREE.LineCurve3(from, to), 1, 0.035 * Math.pow(0.6, 3 - depth), 6);
    add(g, geo, GMAT.whiteStone);
    if (depth === 0) { tips.push(to); return; }
    for (let i = 0; i < 3; i++) {
      const d = dir.clone().add(V3((r() - 0.5) * 1.3, 0.2 + r() * 0.3, (r() - 0.5) * 0.9)).normalize();
      branch(to, d, len * 0.68, depth - 1);
    }
    tips.push(to);
  };
  branch(V3(0, 0.45, 0), V3(0, 1, 0), 0.75, 3);
  // hanging wish cards in pastel colours
  const cols = [0xf6d3d8, 0xe9e0f4, 0xfbf3da, 0xffffff];
  const card = new THREE.BoxGeometry(0.06, 0.09, 0.003);
  tips.forEach((t, i) => {
    if (t.y < 1.0) return;
    add(g, new THREE.CylinderGeometry(0.002, 0.002, 0.12, 3), MAT.gold, t.x, t.y - 0.06, t.z);
    add(g, card, P({ color: cols[i % 4], roughness: 0.8, side: THREE.DoubleSide }), t.x, t.y - 0.16, t.z, 0, r() * 3, 0);
  });
  flowers(g, { shape: 'dome', center: V3(0, 0.5, 0), radius: 0.3, count: 140, size: 0.05, mat: main, accent: MAT.ivoryPetal, accentShare: 0.3, leaves: 0.8, seed: 192 });
  // polaroid wall on an easel stand
  const pw = new THREE.Group();
  for (const s of [-1, 1]) add(pw, new RoundedBoxGeometry(0.05, 1.9, 0.05, 2, 0.015), GMAT.brass, s * 0.65, 0.95, 0);
  add(pw, new RoundedBoxGeometry(1.4, 0.04, 0.4, 2, 0.01), GMAT.brass, 0, 0.02, 0);
  const wall = signPlane(1.25, 1.3, (x, w, h, f) => {
    x.fillStyle = '#f7f1e6'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#6b5a3c'; x.font = `italic 600 46px ${f}, serif`; x.fillText('Leave us a memory', w / 2, 50);
    const pal = ['#d9b8a3', '#a8b8c8', '#c4a8c8', '#b8c8a8', '#e0c49a', '#c8a8b0'];
    for (let i = 0; i < 16; i++) {
      const cx = 60 + (i % 4) * 118, cy = 100 + Math.floor(i / 4) * 105;
      x.save(); x.translate(cx + 45, cy + 45); x.rotate((i * 37 % 11 - 5) * 0.02);
      x.fillStyle = '#fff'; x.fillRect(-45, -45, 90, 100);
      x.fillStyle = pal[i % 6]; x.fillRect(-38, -38, 76, 70); x.restore();
    }
  }, { px: 400 });
  wall.position.set(0, 1.2, 0.03); pw.add(wall);
  add(pw, new RoundedBoxGeometry(1.3, 1.36, 0.03, 2, 0.01), GMAT.whiteStone, 0, 1.2, 0.005);
  gardenCluster(pw, { shape: 'dome', centers: [V3(-0.6, 1.85, 0.06), V3(0.62, 0.55, 0.06)], radius: 0.14, count: 130, size: 0.045, mat: main, seed: 193 });
  pw.position.set(1.55, 0, 0.1); pw.rotation.y = -0.3;
  g.add(pw);
  // little round table with cards and pens
  add(g, new THREE.CylinderGeometry(0.35, 0.35, 0.03, 32), GMAT.whiteStone, -1.25, 0.75, 0.3);
  add(g, new THREE.CylinderGeometry(0.04, 0.05, 0.74, 12), GMAT.brass, -1.25, 0.37, 0.3);
  add(g, new THREE.CylinderGeometry(0.2, 0.2, 0.02, 24), GMAT.brass, -1.25, 0.01, 0.3);
  for (let i = 0; i < 5; i++) add(g, card, P({ color: cols[i % 4], roughness: 0.8 }), -1.35 + i * 0.05, 0.77, 0.25 + (i % 2) * 0.08, -Math.PI / 2, 0, i * 0.4);
  add(g, new THREE.CylinderGeometry(0.035, 0.03, 0.1, 16), MAT.porcelain, -1.1, 0.81, 0.4);
  return g;
}


// Aisle flower bed: a 4 m long, low bank of blooms that lines the aisle (laid end to end
// they make a "floor full of flowers"). Other pieces never stack on top of it.
function aisleBed(tint) {
  const g = new THREE.Group();
  const L = 4.0;
  add(g, new RoundedBoxGeometry(L, 0.1, 0.4, 2, 0.03), P({ color: 0x2f4a2a, roughness: 0.95 }), 0, 0.05, 0);
  const main = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  const centers = [];
  for (let x = -L / 2 + 0.2; x <= L / 2 - 0.2; x += 0.3) centers.push(V3(x, 0.12, (Math.round(x * 10) % 2 ? 0.05 : -0.05)));
  gardenCluster(g, { shape: 'dome', centers, radius: 0.24, count: 520, size: 0.058, mat: main, seed: 201, low: true, shadows: false });
  // a few taller lilac and ivory sprays rising out of the bed
  const sprays = [];
  for (let x = -L / 2 + 0.45; x < L / 2; x += 0.9) sprays.push(V3(x, 0.36, 0));
  flowers(g, { shape: 'dome', centers: sprays, radius: 0.1, count: 110, size: 0.04, mat: BLOOM.lilac, accent: MAT.ivoryPetal, accentShare: 0.45, leaves: 0.3, seed: 202, low: true, shadows: false });
  return g;
}


// Flowers tumbling down beside the stage stairs: 1.2 m high at the stage (−Z), low at the floor (+Z)
function stairFlowers(tint) {
  const g = new THREE.Group();
  const D = 2.2, H = 1.12;
  const wedge = new THREE.Shape();
  wedge.moveTo(-D / 2, 0); wedge.lineTo(D / 2, 0); wedge.lineTo(D / 2, 0.08); wedge.lineTo(-D / 2, H - 0.12); wedge.lineTo(-D / 2, 0);
  const geo = new THREE.ExtrudeGeometry(wedge, { depth: 0.36, bevelEnabled: false });
  geo.translate(0, 0, -0.18); geo.rotateY(-Math.PI / 2);           // shape x → piece z
  add(g, geo, P({ color: 0x4c6344, roughness: 0.95 }));
  const main = tinted(tint, { roughness: 0.6, sheen: 0.8 });
  const centers = [];
  for (let i = 0; i <= 9; i++) {
    const t = i / 9, z = -D / 2 + 0.1 + t * (D - 0.1), y = (H - 0.16) * (1 - t) + 0.1;
    centers.push(V3(i % 2 ? 0.09 : -0.09, y, z));
    if (y > 0.5) centers.push(V3(i % 2 ? -0.1 : 0.1, y * 0.5, z));
  }
  gardenCluster(g, { shape: 'dome', centers, radius: 0.24, count: 640, size: 0.062, mat: main, seed: 211, low: true });
  flowers(g, { shape: 'dome', centers: [V3(0, H + 0.06, -0.9), V3(0, 0.82, -0.3), V3(0, 0.5, 0.35)], radius: 0.16, count: 60, size: 0.085, mat: MAT.ivoryPetal, accent: BLOOM.blush, accentShare: 0.35, leaves: 0.8, seed: 212 });
  return g;
}

// Small round linen table used by the guest-book stations
function roundLinen(g, R = 0.5, H = 0.75) {
  g.add(clothDrape(R, H, MAT.linen));
  return H + 0.006;
}
// Little sign in a frame, leaning back slightly on a table
function tableSign(g, w, h, x, y, z, ry, frame, draw) {
  const f = new THREE.Group();
  add(f, new RoundedBoxGeometry(w + 0.035, h + 0.035, 0.016, 2, 0.006), frame, 0, h / 2 + 0.018, 0);
  const face = signPlane(w, h, draw, { px: 1600 });
  face.position.set(0, h / 2 + 0.018, 0.0095); f.add(face);
  f.position.set(x, y, z); f.rotation.set(-0.14, ry, 0, 'YXZ');
  g.add(f);
}
// Bud vase with a few garden stems
function budVase(g, x, y, z, seed) {
  add(g, new THREE.CylinderGeometry(0.035, 0.045, 0.16, 20), MAT.glass, x, y + 0.08, z);
  for (let i = 0; i < 4; i++) add(g, new THREE.CylinderGeometry(0.002, 0.002, 0.2, 4), MAT.leaf, x + (i - 1.5) * 0.012, y + 0.13, z);
  flowers(g, { shape: 'dome', center: V3(x, y + 0.22, z), radius: 0.075, count: 18, size: 0.034, mat: MAT.ivoryPetal, accent: BLOOM.lilac, accentShare: 0.4, leaves: 1.1, seed });
}

// Audio guest book: a sage rotary phone, guests lift the handset and leave a voice message
function phoneGuestBook(tint) {
  const g = new THREE.Group();
  const y = roundLinen(g);
  const body = tinted(tint, { roughness: 0.28, sheen: 0, clearcoat: 0.7 });
  const ph = new THREE.Group();
  // wedge-shaped body
  const sh = new THREE.Shape();
  sh.moveTo(-0.1, 0); sh.lineTo(0.12, 0); sh.lineTo(0.12, 0.035); sh.lineTo(-0.03, 0.12); sh.lineTo(-0.1, 0.12); sh.lineTo(-0.1, 0);
  const bg = new THREE.ExtrudeGeometry(sh, { depth: 0.17, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 3 });
  bg.translate(0, 0, -0.085); bg.rotateY(-Math.PI / 2);             // shape x → front (+Z)
  add(ph, bg, body, 0, 0.008, 0);
  // dial on the sloping front
  const dial = new THREE.Group();
  add(dial, new THREE.CylinderGeometry(0.062, 0.064, 0.008, 36), MAT.porcelain);
  add(dial, new THREE.TorusGeometry(0.05, 0.011, 8, 36), body, 0, 0.007, 0, Math.PI / 2);
  for (let i = 0; i < 10; i++) { const a = -0.9 + i * 0.5; add(dial, new THREE.CylinderGeometry(0.008, 0.008, 0.004, 12), MAT.blackMatte, Math.cos(a) * 0.05, 0.018, Math.sin(a) * 0.05); }
  add(dial, new THREE.CylinderGeometry(0.024, 0.024, 0.01, 24), MAT.brushedGold, 0, 0.008, 0);
  dial.position.set(0, 0.094, 0.05); dial.rotation.x = 0.515; ph.add(dial);
  // handset across the top
  add(ph, new THREE.CapsuleGeometry(0.017, 0.17, 6, 14), body, 0, 0.178, -0.06, 0, 0, Math.PI / 2);
  for (const s of [-1, 1]) {
    add(ph, new THREE.CylinderGeometry(0.03, 0.036, 0.04, 20), body, s * 0.1, 0.158, -0.06);
    add(ph, new THREE.CylinderGeometry(0.01, 0.012, 0.03, 10), body, s * 0.045, 0.14, -0.06);
  }
  // curly cord
  const pts = [];
  for (let i = 0; i <= 150; i++) {
    const t = i / 150, a = t * Math.PI * 2 * 22, b = t * Math.PI;
    pts.push(V3(-0.12 - Math.sin(b) * 0.09 + Math.cos(a) * 0.008, 0.14 * (1 - t) * (1 - t) + 0.012 + Math.sin(a) * 0.008, -0.06 + Math.sin(b * 0.9) * 0.13));
  }
  add(ph, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 300, 0.0028, 5), body);
  ph.position.set(0.1, y, 0.1); ph.rotation.y = -0.2; ph.scale.setScalar(1.15);
  g.add(ph);
  tableSign(g, 0.26, 0.34, -0.23, y, -0.06, 0.25, MAT.lightWood, (x, w, h, f) => {
    x.fillStyle = '#fbf8f1'; x.fillRect(0, 0, w, h); x.fillStyle = '#4d5743';
    x.font = `italic 600 ${h * 0.17}px ${f}, serif`; x.fillText('Hello!', w / 2, h * 0.2);
    x.font = `600 ${h * 0.058}px ${f}, serif`;
    ['Pick up the phone', 'and leave us a message', 'after the tone.', '', 'Hang up when you finish.'].forEach((l, i) => x.fillText(l, w / 2, h * (0.4 + i * 0.085)));
    x.font = `italic 600 ${h * 0.056}px ${f}, serif`; x.fillText('With love, the newlyweds', w / 2, h * 0.89);
  });
  // small marquee heart with warm bulbs
  const hs = new THREE.Shape();
  hs.moveTo(0, -0.1); hs.bezierCurveTo(-0.16, 0.02, -0.1, 0.13, 0, 0.06); hs.bezierCurveTo(0.1, 0.13, 0.16, 0.02, 0, -0.1);
  add(g, new THREE.ExtrudeGeometry(hs, { depth: 0.035, bevelEnabled: false }), GMAT.brass, 0.1, y + 0.1, -0.24);
  for (const p of hs.getSpacedPoints(11)) add(g, new THREE.SphereGeometry(0.008, 8, 6), GMAT.bulb, 0.1 + p.x * 0.78, y + 0.1 + p.y * 0.78, -0.2).castShadow = false;
  budVase(g, 0.34, y, -0.13, 221);
  return g;
}

// Polaroid guest book: instant camera, open album, props and an arched sign
function polaroidGuestBook(tint) {
  const g = new THREE.Group();
  const y = roundLinen(g, 0.58);
  // open album with photos (drawn)
  for (const s of [-1, 1]) {
    add(g, new RoundedBoxGeometry(0.25, 0.018, 0.32, 2, 0.005), MAT.lightWood, s * 0.127 - 0.06, y + 0.009, 0.22);
    const page = signPlane(0.235, 0.3, (x, w, h, f) => {
      x.fillStyle = '#fbf7ee'; x.fillRect(0, 0, w, h);
      const skin = ['#c98f74', '#e2b394'], bg = ['#71806a', '#8b7c6c', '#97a08c', '#6d7467'];
      for (let i = 0; i < 4; i++) {
        x.save(); x.translate(w * (0.28 + (i % 2) * 0.44), h * (0.27 + Math.floor(i / 2) * 0.45)); x.rotate((i * 37 % 5 - 2) * 0.03);
        const a = w * 0.17;
        x.shadowColor = 'rgba(0,0,0,0.3)'; x.shadowBlur = 8; x.fillStyle = '#fff'; x.fillRect(-a, -a * 1.1, a * 2, a * 2.5); x.shadowBlur = 0;
        x.fillStyle = bg[(i + (s > 0 ? 2 : 0)) % 4]; x.fillRect(-a * 0.86, -a * 0.96, a * 1.72, a * 1.75);
        for (const k of [-1, 1]) {                                     // a little couple
          x.fillStyle = k < 0 ? '#f7f2ea' : '#2f3230'; x.beginPath(); x.ellipse(k * a * 0.3, a * 0.75, a * 0.32, a * 0.75, 0, Math.PI, 0); x.fill();
          x.fillStyle = skin[(i + (k > 0 ? 1 : 0)) % 2]; x.beginPath(); x.arc(k * a * 0.27, -a * 0.2, a * 0.21, 0, 7); x.fill();
        }
        x.fillStyle = '#5b5348'; x.font = `italic 600 ${a * 0.36}px ${f}, serif`; x.fillText(['Best day!', 'Congrats', 'So happy', 'Love you'][i], 0, a * 1.1);
        x.restore();
      }
    }, { px: 1700 });
    page.position.set(s * 0.127 - 0.06, y + 0.0195, 0.22); page.rotation.x = -Math.PI / 2; g.add(page);
  }
  add(g, new THREE.CylinderGeometry(0.004, 0.004, 0.14, 8), MAT.gold, 0.23, y + 0.006, 0.24, Math.PI / 2, 0, 0.3);
  // arched sign
  const arch = new THREE.Shape();
  arch.moveTo(-0.13, 0); arch.lineTo(-0.13, 0.25); arch.absarc(0, 0.25, 0.13, Math.PI, 0, true); arch.lineTo(0.13, 0); arch.lineTo(-0.13, 0);
  add(g, new THREE.ExtrudeGeometry(arch, { depth: 0.008, bevelEnabled: false, curveSegments: 24 }), MAT.porcelain, -0.06, y + 0.02, -0.2);
  add(g, new RoundedBoxGeometry(0.3, 0.03, 0.06, 2, 0.008), MAT.lightWood, -0.06, y + 0.015, -0.2);
  const words = signPlane(0.22, 0.24, (x, w, h, f) => {
    x.fillStyle = '#fdfcf8'; x.fillRect(0, 0, w, h); x.fillStyle = '#8a744f';
    x.font = `600 ${h * 0.1}px ${f}, serif`; x.fillText('TAKE A PHOTO', w / 2, h * 0.16); x.fillText('SIGN OUR BOOK', w / 2, h * 0.76);
    x.font = `italic 600 ${h * 0.2}px ${f}, serif`; x.fillText('stick it in', w / 2, h * 0.46);
  }, { px: 1700 });
  words.position.set(-0.06, y + 0.18, -0.19); g.add(words);
  // instant camera
  const cam = new THREE.Group();
  const shell = tinted(tint, { roughness: 0.35, sheen: 0, clearcoat: 0.5 });
  add(cam, new RoundedBoxGeometry(0.11, 0.12, 0.055, 4, 0.02), shell, 0, 0.06, 0);
  add(cam, new THREE.CylinderGeometry(0.034, 0.037, 0.03, 28), shell, 0, 0.052, 0.038, Math.PI / 2);
  add(cam, new THREE.CylinderGeometry(0.02, 0.02, 0.006, 24), MAT.blackGloss, 0, 0.052, 0.055, Math.PI / 2);
  add(cam, new RoundedBoxGeometry(0.03, 0.02, 0.008, 2, 0.003), MAT.silver, 0.028, 0.1, 0.028);
  add(cam, new RoundedBoxGeometry(0.018, 0.014, 0.008, 2, 0.003), MAT.blackGloss, -0.03, 0.1, 0.028);
  cam.position.set(0.22, y, -0.1); cam.rotation.y = -0.3; cam.scale.setScalar(1.25); g.add(cam);
  // heart glasses on sticks in a gold box
  for (const z of [-0.06, 0.06]) add(g, new RoundedBoxGeometry(0.16, 0.07, 0.004, 1, 0.001), MAT.acrylic, -0.36, y + 0.037, -0.04 + z);
  add(g, new RoundedBoxGeometry(0.165, 0.006, 0.125, 1, 0.002), GMAT.brass, -0.36, y + 0.004, -0.04);
  const heart = new THREE.Shape();
  heart.moveTo(0, -0.03); heart.bezierCurveTo(-0.045, 0.005, -0.03, 0.038, 0, 0.018); heart.bezierCurveTo(0.03, 0.038, 0.045, 0.005, 0, -0.03);
  const hg = new THREE.ExtrudeGeometry(heart, { depth: 0.003, bevelEnabled: false, curveSegments: 10 });
  [[-0.4, 0.2, MAT.blackMatte], [-0.33, 0.17, BLOOM.blush], [-0.37, 0.13, GMAT.euca]].forEach(([x, h, m], i) => {
    for (const s of [-1, 1]) add(g, hg, m, x + s * 0.028, y + h, -0.05 + i * 0.02);
    add(g, new THREE.CylinderGeometry(0.002, 0.002, h, 4), MAT.lightWood, x + 0.04, y + h / 2, -0.05 + i * 0.02);
  });
  budVase(g, 0.38, y, -0.2, 231);
  add(g, new THREE.CylinderGeometry(0.036, 0.03, 0.05, 20), MAT.glass, 0.4, y + 0.025, 0.06); candle(g, 0.4, 0.06, 0.03, 0.022, y);
  return g;
}

// Buffet for the dining area: 3 m linen table, brass chafing dishes, bread, fruit, plates and flowers
function buffetTable(tint) {
  const g = new THREE.Group();
  const L = 3.0, W = 0.8, H = 0.85;
  drapedTop(g, L, W, H, tinted(tint, { roughness: 0.85 }));
  flowers(g, { shape: 'plane', width: L, height: 0.16, depth: 0.09, center: V3(0, H - 0.16, W / 2 + 0.05), count: 200, size: 0.046, mat: MAT.ivoryPetal, accent: BLOOM.blush, accentShare: 0.4, leaves: 1.4, seed: 241, low: true });
  const foods = [0xd9a441, 0x9c4f2a, 0xf1e6c8, 0x6f8f3f];           // curry, rendang, rice, greens
  foods.forEach((col, i) => {
    const x = -0.82 + i * 0.5;
    add(g, new RoundedBoxGeometry(0.42, 0.1, 0.34, 3, 0.02), MAT.silver, x, H + 0.17, 0.02);
    for (const sx of [-1, 1]) add(g, new RoundedBoxGeometry(0.014, 0.12, 0.3, 1, 0.004), GMAT.brass, x + sx * 0.18, H + 0.06, 0.02);
    add(g, new RoundedBoxGeometry(0.37, 0.03, 0.29, 2, 0.01), P({ color: col, roughness: 0.7, bumpMap: speckleTex, bumpScale: 4 }), x, H + 0.215, 0.02);
    // lid rolled open behind
    const lid = add(g, new THREE.CylinderGeometry(0.15, 0.15, 0.4, 28, 1, false, 0, Math.PI), MAT.silver, x, H + 0.26, -0.17, 0.5, 0, Math.PI / 2);
    lid.scale.z = 0.9;
    add(g, new THREE.CylinderGeometry(0.008, 0.008, 0.16, 8), GMAT.brass, x, H + 0.42, -0.2, 0, 0, Math.PI / 2);
  });
  for (let i = 0; i < 12; i++) add(g, new THREE.CylinderGeometry(0.13, 0.1, 0.01, 32), MAT.porcelain, -1.28, H + 0.02 + i * 0.011, 0.08);
  // fruit stand
  add(g, new THREE.CylinderGeometry(0.16, 0.15, 0.012, 32), GMAT.brass, 1.2, H + 0.16, 0.06);
  add(g, new THREE.CylinderGeometry(0.018, 0.06, 0.15, 16), GMAT.brass, 1.2, H + 0.085, 0.06);
  const fr = [0xb5473c, 0xe2a33b, 0x93a94f], r = rng(242);
  for (let i = 0; i < 14; i++) { const a = r() * 6.28, q = r() * 0.11; add(g, new THREE.SphereGeometry(0.034, 14, 10), P({ color: fr[i % 3], roughness: 0.4 }), 1.2 + Math.cos(a) * q, H + 0.2 + (i > 8 ? 0.05 : 0), 0.06 + Math.sin(a) * q); }
  gardenCluster(g, { shape: 'dome', centers: [V3(1.3, H + 0.1, -0.25), V3(-1.3, H + 0.1, -0.25)], radius: 0.15, count: 110, size: 0.045, mat: BLOOM.blush, seed: 243 });
  return g;
}

// Snack cart for the standing area: striped canopy, macarons, cupcakes and cones
function snackCart(tint) {
  const g = new THREE.Group();
  const paint = tinted(tint, { roughness: 0.5, sheen: 0, clearcoat: 0.3 });
  add(g, new RoundedBoxGeometry(1.5, 0.5, 0.6, 3, 0.02), paint, 0, 0.66, 0);
  add(g, new RoundedBoxGeometry(1.64, 0.04, 0.72, 2, 0.012), MAT.lightWood, 0, 0.93, 0);
  for (const x of [-0.5, 0.5]) for (const z of [-0.33, 0.33]) {
    add(g, new THREE.TorusGeometry(0.26, 0.018, 8, 36), GMAT.brass, x, 0.28, z);
    for (let k = 0; k < 4; k++) add(g, new THREE.CylinderGeometry(0.007, 0.007, 0.5, 5), GMAT.brass, x, 0.28, z, 0, 0, k * Math.PI / 4);
  }
  for (const x of [-0.74, 0.74]) for (const z of [-0.28, 0.28]) add(g, new THREE.CylinderGeometry(0.015, 0.015, 1.2, 10), GMAT.brass, x, 1.53, z);
  for (let i = 0; i < 10; i++) {                                      // canopy stripes
    const m = i % 2 ? paint : MAT.linen, x = -0.765 + i * 0.17;
    add(g, new THREE.BoxGeometry(0.17, 0.02, 0.45), m, x, 2.2, 0.2, 0.42);
    add(g, new THREE.BoxGeometry(0.17, 0.02, 0.45), m, x, 2.2, -0.2, -0.42);
    add(g, new THREE.BoxGeometry(0.17, 0.13, 0.012), m, x, 2.05, 0.4);
  }
  const board = signPlane(0.9, 0.24, (x, w, h, f) => { x.fillStyle = '#fbf7ee'; x.fillRect(0, 0, w, h); x.fillStyle = '#75623f'; x.font = `italic 600 ${h * 0.55}px ${f}, serif`; x.fillText('Sweet treats', w / 2, h * 0.52); });
  board.position.set(0, 0.67, 0.305); g.add(board);
  const pastel = [0xf0c7c7, 0xd5dfc3, 0xf3e6c0, 0xd9cce6].map(c => P({ color: c, roughness: 0.65 }));
  // macaron tower
  for (let t = 0; t < 4; t++) {
    const R = 0.16 - t * 0.035, yy = 1.0 + t * 0.07, n = 10 - t * 2;
    add(g, new THREE.CylinderGeometry(R + 0.02, R + 0.02, 0.008, 28), MAT.porcelain, -0.5, yy - 0.03, 0);
    for (let i = 0; i < n; i++) { const a = i / n * 6.283; add(g, new THREE.CylinderGeometry(0.026, 0.026, 0.026, 14), pastel[(i + t) % 4], -0.5 + Math.cos(a) * R, yy, Math.sin(a) * R); }
  }
  // cupcakes on a tray
  add(g, new RoundedBoxGeometry(0.5, 0.012, 0.36, 2, 0.005), GMAT.brass, 0.03, 0.965, 0.04);
  for (let i = 0; i < 12; i++) { const x = -0.15 + (i % 4) * 0.12, z = -0.08 + Math.floor(i / 4) * 0.12; add(g, new THREE.CylinderGeometry(0.036, 0.026, 0.045, 14), MAT.lightWood, x, 0.995, z); add(g, new THREE.ConeGeometry(0.036, 0.055, 14), pastel[i % 4], x, 1.043, z); }
  // jars of cookies
  for (let j = 0; j < 2; j++) { const x = 0.45 + j * 0.19; add(g, new THREE.CylinderGeometry(0.07, 0.07, 0.2, 24), MAT.glass, x, 1.06, -0.04); add(g, new THREE.CylinderGeometry(0.06, 0.06, 0.12, 20), P({ color: j ? 0xc58a4d : 0xe7cfa4, roughness: 0.9, bumpMap: speckleTex, bumpScale: 5 }), x, 1.02, -0.04); add(g, new THREE.CylinderGeometry(0.074, 0.074, 0.018, 24), GMAT.brass, x, 1.17, -0.04); }
  flowers(g, { shape: 'dome', centers: [V3(-0.78, 2.02, 0.36), V3(0.78, 2.02, 0.36), V3(-0.7, 2.12, 0.38)], radius: 0.13, count: 90, size: 0.045, mat: BLOOM.blush, accentShare: 0.4, leaves: 0.8, seed: 251 });
  return g;
}

// Festoon lights: three long swags of warm bulbs across the hall (hangs from the ceiling)
function festoonLights() {
  const g = new THREE.Group();
  const W = 14, top = 1.0, per = 29, rows = [-2.4, 0, 2.4];
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 6, 4), GMAT.bulb, rows.length * per);
  bulbs.userData.keep = true;
  let k = 0;
  for (const z of rows) {
    const at = t => V3((t - 0.5) * W, top - 0.05 - Math.abs(Math.sin(t * Math.PI * 2)) * 0.7, z);
    const pts = []; for (let i = 0; i <= 48; i++) pts.push(at(i / 48));
    add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.008, 3), MAT.blackMatte).castShadow = false;
    for (const t of [0, 0.5, 1]) add(g, new THREE.CylinderGeometry(0.006, 0.006, 0.08, 5), MAT.cord, (t - 0.5) * W, top - 0.02, z).castShadow = false;
    for (let i = 0; i < per; i++) { const p = at((i + 0.5) / per); bulbs.setMatrixAt(k++, _m.makeTranslation(p.x, p.y - 0.07, p.z)); }
  }
  g.add(bulbs);
  return g;
}

// Smooth quality: plain-coloured parts of a piece become one mesh (the colours move into the shape itself),
// and so do its flowers. A dining table goes from 25 drawing commands to about 8.
const LITE = {
  matte: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.62 }),
  matte2: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.62, side: THREE.DoubleSide }),
  metal: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.32, metalness: 1 }),
  petal: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, vertexColors: true, side: THREE.DoubleSide }),
  leaf: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58, side: THREE.DoubleSide })
};
function liteGroup(m) {
  if (!m.isMeshStandardMaterial || m.userData.tint || m.map || m.normalMap || m.alphaMap || m.emissiveMap || m.transparent || m.vertexColors) return null;
  if (m.emissive.getHex() && m.emissiveIntensity > 0.1) return null;
  if (m.metalness > 0.5) return LITE.metal;
  return m.side === THREE.DoubleSide ? LITE.matte2 : LITE.matte;
}
function joinFlowers(list) {
  const groups = new Map(), rest = [];
  for (const im of list) {
    if (!im.isInstancedMesh || !im.userData.lod) { rest.push(im); continue; }
    const leaf = im.userData.lod === 'leaf', own = im.material.userData.tint;
    const key = `${leaf ? 'leaf' : own ? im.material.uuid : 'petal'}|${im.userData.lod}|${im.castShadow}`;
    if (!groups.has(key)) groups.set(key, { mat: leaf ? LITE.leaf : own ? im.material : LITE.petal, own, list: [] });
    groups.get(key).list.push(im);
  }
  for (const { mat, own, list: ims } of groups.values()) {
    // Mix the colours evenly through the list, so showing fewer far away keeps the same blend
    const picks = [];
    for (const im of ims) for (let i = 0; i < im.userData.full; i++) picks.push([(i + 0.5) / im.userData.full, im, i]);
    if (!picks.length) continue;
    picks.sort((a, b) => a[0] - b[0]);
    const out = new THREE.InstancedMesh(ims[0].geometry, mat, picks.length);
    picks.forEach(([, im, i], k) => {
      im.getMatrixAt(i, _m); out.setMatrixAt(k, _m.premultiply(im.matrix));
      if (im.instanceColor) im.getColorAt(i, _c); else _c.setRGB(1, 1, 1);
      out.setColorAt(k, own ? _c : _c.multiply(im.material.color));
    });
    out.castShadow = ims[0].castShadow; out.receiveShadow = true;
    out.userData = { keep: true, lod: ims[0].userData.lod, full: picks.length };
    rest.push(out);
  }
  return rest;
}

// (splitShadows keeps parts that cast shadows apart from parts that don't, as in the hall's own walls)
export function bake(root, lite = false, splitShadows = false) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const keep = [];
  root.traverse(o => {
    if (o === root) return;
    const flame = lite && o.userData.flame;
    if (o.isInstancedMesh || (o.userData.keep && !flame) || (o.isMesh && Array.isArray(o.material))) { keep.push(o); return; }
    if (!o.isMesh) return;
    let skip = false;
    if (!flame) for (let p = o.parent; p && p !== root; p = p.parent) if (p.userData.keep) skip = true;
    if (skip) return;
    const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone());
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    geo.morphAttributes = {};
    const joined = lite ? liteGroup(o.material) : null;
    if (joined) {
      const n = geo.attributes.position.count, col = new Float32Array(n * 3), c = o.material.color;
      for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    const mat = joined || o.material;
    const k = mat.uuid + (splitShadows && o.castShadow);
    if (!buckets.has(k)) buckets.set(k, { mat, geos: [], cast: false, flame });
    const b = buckets.get(k);
    b.geos.push(geo);
    b.cast = b.cast || o.castShadow;
  });
  const out = new THREE.Group();
  for (const { mat, geos, cast, flame } of buckets.values()) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    if (flame) m.userData.flame = true;
    out.add(m);
  }
  for (const o of keep) {
    // keep object's placement relative to the piece root
    const mw = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    o.removeFromParent();
    mw.decompose(o.position, o.quaternion, o.scale);
    o.updateMatrix();
  }
  for (const o of lite ? joinFlowers(keep) : keep) out.add(o);
  return out;
}

// -----------------------------------------------------------------------------
// Poly Haven loader — fetches the file list so every texture/bin path resolves
// -----------------------------------------------------------------------------
const phCache = new Map();
export function loadPolyHaven(id) {
  if (phCache.has(id)) return phCache.get(id);
  const job = (async () => {
    const res = await fetch(`https://api.polyhaven.com/files/${id}`);
    if (!res.ok) throw new Error('Model list unavailable');
    const files = await res.json();
    const entry = files.gltf['1k']?.gltf || files.gltf['2k'].gltf;
    const include = {};
    for (const [rel, v] of Object.entries(entry.include || {})) include[rel] = v.url;
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(url => {
      for (const rel in include) if (url.endsWith('/' + rel) || url.endsWith(rel)) return include[rel];
      return url;
    });
    const loader = new GLTFLoader(manager);
    loader.setCrossOrigin('anonymous');
    const gltf = await loader.loadAsync(entry.url);
    prepareModel(gltf.scene);
    return gltf.scene;
  })();
  phCache.set(id, job);
  job.catch(() => phCache.delete(id));
  return job;
}

const glbCache = new Map();
export function loadGLB(url, tweak) {
  if (glbCache.has(url)) return glbCache.get(url);
  const loader = new GLTFLoader();
  loader.setCrossOrigin('anonymous');
  const job = loader.loadAsync(url).then(g => { prepareModel(g.scene, tweak); return g.scene; });
  glbCache.set(url, job);
  job.catch(() => glbCache.delete(url));
  return job;
}

function prepareModel(root, tweak) {
  root.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      if (m.map) m.map.anisotropy = 8;
      if (m.alphaTest > 0 || m.transparent) m.side = THREE.DoubleSide;
    }
    if (tweak) tweak(o);
  });
}

// Wrap a loaded model so its base sits on y = 0, centred in X/Z.
// Uses its true size when sensible; otherwise scales it to the expected height.
export function fitModel(template, expectH) {
  const clone = template.clone(true);
  const box = new THREE.Box3().setFromObject(clone);
  const size = box.getSize(new THREE.Vector3());
  if (!(size.y > expectH * 0.4 && size.y < expectH * 2.5)) {
    clone.scale.multiplyScalar(expectH / Math.max(size.y, 0.001));
  }
  const b2 = new THREE.Box3().setFromObject(clone);
  const c2 = b2.getCenter(new THREE.Vector3());
  const w = new THREE.Group();
  clone.position.sub(new THREE.Vector3(c2.x, b2.min.y, c2.z));
  w.add(clone);
  return w;
}

// =============================================================================
// THE CATALOGUE
// kind: craft (built in code) | ph (Poly Haven real model) | glb (sample model)
// h: expected real height (m)   hang: hangs from the ceiling   overhead: above the walkway (hidden with the hanging pieces while editing)   glow: gives light
// =============================================================================
const K = 'https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Assets@main/Models/';
export const CATALOG = [
  // ---- Seating ----
  { id: 'chiavari', name: 'Gold Chiavari chair', cat: 'seating', kind: 'craft', h: 0.98, tint: '#f3ecdf', build: t => chiavari(tinted(t)) },
  { id: 'ghost', name: 'Ghost chair', cat: 'seating', kind: 'craft', h: 0.95, build: () => ghostChair() },
  { id: 'bridalSofa', name: 'Bridal velvet sofa', cat: 'seating', kind: 'glb', h: 0.95, url: K + 'GlamVelvetSofa/glTF-Binary/GlamVelvetSofa.glb' },
  { id: 'ArmChair_01', also: 'garden', name: 'Classic armchair', cat: 'seating', kind: 'ph', h: 0.95 },
  { id: 'GreenChair_01', name: 'Velvet dining chair', cat: 'seating', kind: 'ph', h: 0.9 },
  { id: 'Sofa_01', also: 'garden', name: 'Lounge sofa', cat: 'seating', kind: 'ph', h: 0.85 },
  { id: 'sofa_02', name: 'Modern sofa', cat: 'seating', kind: 'ph', h: 0.8 },
  { id: 'sofa_03', name: 'Tufted sofa', cat: 'seating', kind: 'ph', h: 0.8 },
  { id: 'mid_century_lounge_chair', name: 'Lounge chair', cat: 'seating', kind: 'ph', h: 0.8 },
  { id: 'Ottoman_01', name: 'Ottoman', cat: 'seating', kind: 'ph', h: 0.45 },
  { id: 'dining_chair_02', name: 'Wooden dining chair', cat: 'seating', kind: 'ph', h: 0.95 },
  { id: 'chinese_armchair', name: 'Carved armchair', cat: 'seating', kind: 'ph', h: 1.0 },
  { id: 'painted_wooden_bench', name: 'Painted bench', cat: 'seating', kind: 'ph', h: 0.8 },
  { id: 'bar_chair_round_01', name: 'Bar stool', cat: 'seating', kind: 'ph', h: 1.0 },

  // ---- Tables ----
  { id: 'banquet', name: 'Banquet table for 10', cat: 'tables', kind: 'craft', h: 1.7, tint: '#f3ecdf', build: t => banquetSet(t) },
  { id: 'longTable', name: 'Long feast table', cat: 'tables', kind: 'craft', h: 1.0, tint: '#f3ecdf', build: t => longTable(t) },
  { id: 'cocktail', also: 'garden', name: 'Cocktail table', cat: 'tables', kind: 'craft', h: 1.3, tint: '#f3ecdf', build: t => cocktailTable(t) },
  { id: 'cake', also: 'garden', name: 'Wedding cake table', cat: 'tables', kind: 'craft', h: 1.3, tint: '#eab8bd', build: t => cakeTable(t) },
  { id: 'round_wooden_table_01', name: 'Round wooden table', cat: 'tables', kind: 'ph', h: 0.76 },
  { id: 'ClassicConsole_01', name: 'Classic console', cat: 'tables', kind: 'ph', h: 0.85 },
  { id: 'coffee_table_round_01', also: 'garden', name: 'Round coffee table', cat: 'tables', kind: 'ph', h: 0.45 },
  { id: 'side_table_tall_01', name: 'Tall side table', cat: 'tables', kind: 'ph', h: 0.7 },
  { id: 'gallinera_table', name: 'Rustic table', cat: 'tables', kind: 'ph', h: 0.76 },

  // ---- Flowers & plants ----
  { id: 'arch', name: 'Moon-gate flower arch', cat: 'flowers', kind: 'craft', h: 2.7, tint: '#eab8bd', build: t => flowerArch(t) },
  { id: 'pillar', name: 'Flower pillar stand', cat: 'flowers', kind: 'craft', h: 1.5, tint: '#f3ecdf', build: t => flowerPillar(t) },
  { id: 'centerpiece', name: 'Rose vase', cat: 'flowers', kind: 'craft', h: 0.4, tint: '#c95f72', build: t => roseCenterpiece(t) },
  { id: 'flowerWall', name: 'Flower wall', cat: 'flowers', kind: 'craft', h: 2.6, tint: '#eab8bd', build: t => flowerWall(t) },
  { id: 'vaseFlowers', name: 'Glass vase bouquet', cat: 'flowers', kind: 'glb', h: 0.6, url: K + 'GlassVaseFlowers/glTF-Binary/GlassVaseFlowers.glb' },
  { id: 'potted_plant_02', name: 'Potted palm', cat: 'flowers', kind: 'ph', h: 1.2 },
  { id: 'potted_plant_04', name: 'Succulent pot', cat: 'flowers', kind: 'ph', h: 0.4 },
  { id: 'pachira_aquatica_01', name: 'Money tree', cat: 'flowers', kind: 'ph', h: 1.5 },
  { id: 'anthurium_botany_01', name: 'Anthurium', cat: 'flowers', kind: 'ph', h: 0.6 },
  { id: 'calathea_orbifolia_01', name: 'Calathea', cat: 'flowers', kind: 'ph', h: 0.6 },
  { id: 'fern_02', name: 'Fern', cat: 'flowers', kind: 'ph', h: 0.7 },
  { id: 'shrub_sorrel_01', name: 'Flowering shrub', cat: 'flowers', kind: 'ph', h: 0.5 },

  // ---- Lighting ----
  { id: 'Chandelier_01', name: 'Crystal chandelier', cat: 'lighting', kind: 'ph', h: 1.0, hang: true, glow: 1 },
  { id: 'Chandelier_02', name: 'Brass chandelier', cat: 'lighting', kind: 'ph', h: 1.0, hang: true, glow: 1 },
  { id: 'Chandelier_03', name: 'Candle chandelier', cat: 'lighting', kind: 'ph', h: 1.0, hang: true, glow: 1 },
  { id: 'chinese_chandelier', name: 'Lantern chandelier', cat: 'lighting', kind: 'ph', h: 1.0, hang: true, glow: 1 },
  { id: 'lantern_chandelier_01', also: 'garden', name: 'Glass lantern pendant', cat: 'lighting', kind: 'ph', h: 0.8, hang: true, glow: 1 },
  { id: 'candles', name: 'Candle cluster', cat: 'lighting', kind: 'craft', h: 0.35, glow: 0.6, build: () => candleCluster() },
  { id: 'candelabra', also: 'garden', name: 'Floor candelabra', cat: 'lighting', kind: 'craft', h: 1.7, glow: 0.8, build: () => candelabra() },
  { id: 'uplight', name: 'Colour uplight', cat: 'lighting', kind: 'craft', h: 0.2, tint: '#b8a6d8', glow: 1.4, build: t => uplight(t) },
  { id: 'Lantern_01', name: 'Brass lantern', cat: 'lighting', kind: 'ph', h: 0.45, glow: 0.5 },
  { id: 'brass_diya_lantern', name: 'Diya lantern', cat: 'lighting', kind: 'ph', h: 0.4, glow: 0.5 },
  { id: 'vintage_oil_lamp', name: 'Oil lamp', cat: 'lighting', kind: 'ph', h: 0.45, glow: 0.5 },
  { id: 'street_lamp_01', name: 'Garden lamp post', cat: 'lighting', kind: 'ph', h: 3.0, glow: 1 },

  // ---- Décor ----
  { id: 'umbrella', name: 'Tiered royal umbrella', cat: 'decor', kind: 'craft', h: 4.1, tint: '#c9a24b', build: t => tieredUmbrella(t) },
  { id: 'welcome', also: 'garden', name: 'Welcome sign', cat: 'decor', kind: 'craft', h: 1.7, tint: '#eab8bd', build: t => welcomeSign(t) },
  { id: 'runner', name: 'Aisle runner & petals', cat: 'decor', kind: 'craft', h: 0.02, tint: '#f3ecdf', flat: true, build: t => aisleRunner(t) },
  { id: 'danceFloor', name: 'Dance floor', cat: 'decor', kind: 'craft', h: 0.03, flat: true, build: () => danceFloor() },
  { id: 'balloons', name: 'Balloon bunch', cat: 'decor', kind: 'craft', h: 2.3, tint: '#eab8bd', build: t => balloons(t) },
  { id: 'gifts', name: 'Gift boxes', cat: 'decor', kind: 'craft', h: 0.7, tint: '#f3ecdf', build: t => giftBoxes(t) },
  { id: 'ornate_mirror_01', name: 'Ornate mirror', cat: 'decor', kind: 'ph', h: 1.2 },
  { id: 'standing_picture_frame_01', name: 'Photo frame', cat: 'decor', kind: 'ph', h: 0.3 },
  { id: 'marble_bust_01', name: 'Marble bust', cat: 'decor', kind: 'ph', h: 0.6 },
  { id: 'horse_statue_01', name: 'Horse statue', cat: 'decor', kind: 'ph', h: 0.4 },
  { id: 'antique_ceramic_vase_01', name: 'Antique vase', cat: 'decor', kind: 'ph', h: 0.4 },
  { id: 'brass_vase_01', name: 'Brass vase', cat: 'decor', kind: 'ph', h: 0.35 },
  { id: 'ceramic_vase_02', name: 'Ceramic vase', cat: 'decor', kind: 'ph', h: 0.35 },
  { id: 'vintage_grandfather_clock_01', name: 'Grandfather clock', cat: 'decor', kind: 'ph', h: 2.0 },
  { id: 'chinese_screen_panels', name: 'Folding screen', cat: 'decor', kind: 'ph', h: 1.8 },
  { id: 'strawberry_chocolate_cake', name: 'Chocolate cake', cat: 'decor', kind: 'ph', h: 0.12 },
  { id: 'wine_bottles_01', name: 'Wine bottles', cat: 'decor', kind: 'ph', h: 0.32 },

  // ---- English garden ----
  { id: 'stoneArch', name: 'Stone garden arch', cat: 'garden', also: 'flowers', kind: 'craft', h: 3.9, walkThrough: true, tint: '#f2c4cc', build: t => stoneArch(t) },
  { id: 'gardenUrn', name: 'Flower urn on pedestal', cat: 'garden', also: 'flowers', kind: 'craft', h: 2.0, tint: '#f2c4cc', build: t => gardenUrn(t) },
  { id: 'hydrangea', name: 'Hydrangea flower bed', cat: 'garden', also: 'flowers', kind: 'craft', h: 0.65, tint: '#f4f3ee', build: t => hydrangeaBed(t) },
  { id: 'lampPost', name: 'Victorian lamp post', cat: 'garden', also: 'lighting', kind: 'craft', h: 3.0, tint: '#2b2b2e', glow: 1, build: t => lampPost(t) },
  { id: 'gardenTable', name: 'Garden feast table for 10', cat: 'garden', also: 'tables', kind: 'craft', h: 1.2, tint: '#4c6638', build: t => gardenFeastTable(t) },
  { id: 'coupleTable', name: 'Bride & groom table', cat: 'garden', also: 'tables', kind: 'craft', h: 1.4, tint: '#f3ecdf', build: t => coupleTable(t) },
  { id: 'parentTable', name: 'Round family table for 8', cat: 'garden', also: 'tables', kind: 'craft', h: 1.1, tint: '#f3ecdf', build: t => parentTable(t) },
  { id: 'crossback', name: 'Crossback chair', cat: 'garden', also: 'seating', kind: 'craft', h: 0.93, build: () => crossbackChair() },
  { id: 'gardenBar', name: 'Garden drinks bar', cat: 'garden', also: 'tables', kind: 'craft', h: 1.45, tint: '#f3ecdf', build: t => gardenBar(t) },
  { id: 'hedgeWall', name: 'Hedge wall & neon sign', cat: 'garden', also: 'decor', kind: 'craft', h: 3.0, tint: '#ffe6ec', build: t => hedgeWall(t) },
  { id: 'floralSwing', name: 'Floral photo swing', cat: 'garden', also: 'decor', kind: 'craft', h: 2.95, tint: '#f2c4cc', build: t => floralSwing(t) },
  { id: 'floralCloud', name: 'Hanging flower cloud', cat: 'garden', also: 'flowers', kind: 'craft', h: 2.4, hang: true, tint: '#f2c4cc', build: t => floralCloud(t) },
  { id: 'aisleArch', name: 'Flower tunnel arch', cat: 'garden', also: 'flowers', kind: 'craft', h: 3.4, walkThrough: true, tint: '#f2c4cc', build: t => floralAisleArch(t) },
  { id: 'flowerGate', name: 'Walkway flower arch', cat: 'garden', also: 'flowers', kind: 'craft', h: 4.5, walkThrough: true, tint: '#f2c4cc', build: t => flowerGate(t) },
  { id: 'flowerRoof', name: 'Flower roof between arches', cat: 'garden', also: 'flowers', kind: 'craft', h: 4.5, walkThrough: true, noStack: true, overhead: true, tint: '#f2c4cc', build: t => flowerRoof(t) },
  { id: 'wallDrape', name: 'Wall curtain with flowers', cat: 'garden', also: 'decor', kind: 'craft', h: 5.3, noStack: true, tint: '#a9b598', build: t => wallDrape(t) },
  { id: 'aisleBed', name: 'Aisle flower bed (4 m)', cat: 'garden', also: 'flowers', kind: 'craft', h: 0.5, tint: '#f2c4cc', noStack: true, build: t => aisleBed(t) },
  { id: 'stairFlowers', name: 'Stair flower cascade', cat: 'garden', also: 'flowers', kind: 'craft', h: 1.4, tint: '#f3d9d3', noStack: true, build: t => stairFlowers(t) },
  { id: 'buffet', name: 'Buffet table', cat: 'garden', also: 'tables', kind: 'craft', h: 1.35, tint: '#f3ecdf', build: t => buffetTable(t) },
  { id: 'snackCart', name: 'Sweet treats cart', cat: 'garden', also: 'tables', kind: 'craft', h: 2.35, tint: '#a9b598', build: t => snackCart(t) },
  { id: 'phoneBook', name: 'Phone guest book', cat: 'garden', also: 'decor', kind: 'craft', h: 1.15, tint: '#66735a', build: t => phoneGuestBook(t) },
  { id: 'polaroidBook', name: 'Polaroid guest book', cat: 'garden', also: 'decor', kind: 'craft', h: 1.2, tint: '#cdbfe0', build: t => polaroidGuestBook(t) },
  { id: 'festoon', name: 'Festoon lights', cat: 'garden', also: 'lighting', kind: 'craft', h: 1.0, hang: true, glow: 1, build: () => festoonLights() },
  { id: 'aircon', name: 'Portable air cooler (large)', cat: 'decor', also: 'garden', kind: 'craft', h: 1.9, tint: '#eef0f2', build: t => portableAircon(t) },
  { id: 'ootd', name: 'OOTD spot with podium & mirror', cat: 'garden', kind: 'craft', h: 3.4, tint: '#f6e3e1', build: t => ootdSpot(t) },
  { id: 'photoBooth', name: 'Floral photobooth', cat: 'garden', kind: 'craft', h: 2.8, tint: '#f2c4cc', build: t => photoBooth(t) },
  { id: 'checkIn', name: 'Guest check-in desk', cat: 'garden', kind: 'craft', h: 1.95, tint: '#f2c4cc', build: t => checkInDesk(t) },
  { id: 'wishTree', name: 'Wishing tree & polaroid wall', cat: 'garden', kind: 'craft', h: 2.4, tint: '#f2c4cc', build: t => wishTree(t) },
  { id: 'rug', name: 'Round lounge rug', cat: 'garden', also: 'decor', kind: 'craft', h: 0.02, tint: '#e8dcc4', flat: true, build: t => roundRug(t) },

  // ---- Stage & music ----
  { id: 'piano', name: 'Grand piano', cat: 'stage', kind: 'craft', h: 1.6, tint: '#0e0e10', build: t => grandPiano(t) },
  { id: 'speaker', name: 'Speaker tower', cat: 'stage', kind: 'craft', h: 2.0, build: () => speakerTower() },
  { id: 'mic', name: 'Microphone stand', cat: 'stage', kind: 'craft', h: 1.6, build: () => micStand() },
  { id: 'projector_screen', name: 'Projector screen', cat: 'stage', kind: 'ph', h: 2.0 }
];

export const CATALOG_BY_ID = Object.fromEntries(CATALOG.map(d => [d.id, d]));

export function thumbUrl(def) {
  return def.kind === 'ph' ? `https://cdn.polyhaven.com/asset_img/thumbs/${def.id}.png?width=256&height=256` : null;
}

// Pieces of the same kind and colour are built once and then share their shapes and materials
// (ten dining tables cost the memory of one).
const templates = new Map();
function craftTemplate(def, tint, lite) {
  const key = `${def.id}|${tint}|${lite}`;
  if (!templates.has(key)) {
    const t = bake(def.build(tint), lite);
    t.traverse(o => { if (o.isInstancedMesh) { o.computeBoundingBox(); o.computeBoundingSphere(); } });
    if (templates.size > 160) templates.delete(templates.keys().next().value);
    templates.set(key, t);
  }
  return templates.get(key);
}
function cloneContent(template) {
  const src = [], out = template.clone(true);
  template.traverse(o => src.push(o));
  let i = 0;
  out.traverse(o => {
    const from = src[i++];
    if (o.isInstancedMesh) { o.instanceMatrix = from.instanceMatrix; o.instanceColor = from.instanceColor; }
  });
  return out;
}

// Build or load the 3D content for a catalogue entry (returns a Promise<Group>)
export async function createContent(def, tint, lite = false) {
  if (LETTERED.has(def.id) && !signFontReady) await signFont;
  if (def.kind === 'craft') return cloneContent(craftTemplate(def, tint || def.tint, lite));
  if (def.kind === 'ph') return fitModel(await loadPolyHaven(def.id), def.h);
  if (def.kind === 'glb') {
    const tweak = def.id === 'bridalSofa' ? sofaTweak : null;
    return fitModel(await loadGLB(def.url, tweak), def.h);
  }
  throw new Error('Unknown piece');
}

function sofaTweak(mesh) {
  const m = mesh.material;
  if (!m || m.metalness > 0.5) return;
  mesh.material = m.clone();
  mesh.material.color.setHex(0xefe6d3);
}

// Re-colour every tintable material inside a placed piece
export function applyTint(obj, hex) {
  if (!obj.userData.ownColours) {       // give this piece its own colours first, so its twins keep theirs
    obj.userData.ownColours = true;
    const copies = new Map();
    const own = m => { if (!m.userData.tint) return m; if (!copies.has(m)) copies.set(m, m.clone()); return copies.get(m); };
    obj.traverse(o => { if (o.material) o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material); });
  }
  obj.traverse(o => {
    if (!o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) if (m.userData.tint) m.color.set(hex);
  });
}
