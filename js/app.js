// =============================================================================
// 3D Hall — main app
// Sections:
//   1. Saved state & settings      7. Lighting moods
//   2. Renderer, camera, effects   8. Walk mode
//   3. Materials & textures        9. Camera views & tour
//   4. Lights                     10. Decorate: placing, moving, editing pieces
//   5. Hall builder               11. Interface (sheet, cards, hall, lighting)
//   6. Built-in wedding decor     12. Main loop & start-up
// =============================================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  CATALOG, CATALOG_BY_ID, CATEGORIES, SWATCHES, createContent, applyTint, setDetail, bake, thumbUrl,
  loadPolyHaven, loadGLB
} from './catalog.js?v=20261216g';
import { EVENTS, gardenPlan } from './events.js?v=20261216g';

const $ = (id) => document.getElementById(id);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarsePointer = matchMedia('(pointer: coarse)').matches;
// Light vibration on phones (only after the user has touched the page, as browsers require)
const buzz = (ms = 10) => { try { if (navigator.userActivation?.isActive) navigator.vibrate?.(ms); } catch { /* not supported */ } };

// =============================================================================
// 1. SAVED STATE & SETTINGS
// =============================================================================
const SAVE_KEY = 'hall3d.save.v1';
const TRIED_KEY = 'hall3d.tried.v1';
const COACH_KEY = 'hall3d.coach.v1';
const BEFORE_KEY = 'hall3d.before.v1';         // quiet safety copy of an older design that the current layout replaced
const DEFAULT_HALL = { length: 63, width: 18, height: 8, stageLength: 10, stageHeight: 1.2 };
const LIMITS = {
  length: [25, 150, 1], width: [12, 40, 1], height: [4.5, 14, 0.5], stageLength: [4, 20, 0.5], stageHeight: [0.5, 2.4, 0.1]
};
const clampN = (v, [min, max], fb) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb; };

const CARPETS = [['Royal blue', '#1d4070'], ['Burgundy', '#5c1b27'], ['Emerald', '#1f4b3a'], ['Charcoal', '#2f3034'], ['Champagne', '#b8a283'], ['Ivory', '#d8cfbe'], ['Mist blue', '#8a98a8']];
const CURTAINS = [['Ivory', '#ffffff'], ['Blush', '#f4d2d4'], ['Champagne', '#efdcb6'], ['Sage', '#d2dec6'], ['Dusty blue', '#cfdae8'], ['Lavender', '#ddd3ee'], ['Forest', '#3e5a43']];

// Is this design made on the current ready-made hall? (The mark lives inside the design itself.)
const isCurrent = d => d?.layout === EVENTS[0].layout;

function readSaved() {
  // A shared link (#d=...) wins over what is saved on this device
  try {
    const m = location.hash.match(/[#&]d=([^&]+)/);
    if (m) {
      const json = decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))));
      const data = JSON.parse(json);
      if (isCurrent(data)) return { data, shared: true };
      window.history.replaceState(null, '', location.pathname);   // a link to an older design opens the current hall
    }
  } catch { /* bad link: ignore */ }
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) return { data: JSON.parse(raw), shared: false };
  } catch { /* storage blocked */ }
  return { data: null, shared: false };
}
const saved = readSaved();
const S = saved.data || {};
const params = new URLSearchParams(location.search);
// Tidy the address: after a fresh-version reload (see index.html), and old ?event= links, which now open the same hall
if (params.has('fresh') || params.has('event')) {
  const clean = new URLSearchParams(location.search);
  clean.delete('fresh'); clean.delete('event');
  const qs = clean.toString();
  window.history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
}

const HALL = {
  length: clampN(params.get('l') ?? S.hall?.length, LIMITS.length, DEFAULT_HALL.length),
  width: clampN(params.get('w') ?? S.hall?.width, LIMITS.width, DEFAULT_HALL.width),
  height: clampN(params.get('h') ?? S.hall?.height, LIMITS.height, DEFAULT_HALL.height),
  stageLength: clampN(params.get('sl') ?? S.hall?.stageLength, LIMITS.stageLength, DEFAULT_HALL.stageLength),
  stageHeight: clampN(params.get('sh') ?? S.hall?.stageHeight, LIMITS.stageHeight, DEFAULT_HALL.stageHeight),
  aisleWidth: 3.0,   // a real wedding aisle: room for the couple and two attendants side by side
  stairDepth: 2.2
};
const toggleState = Object.assign({ decor: true, sideStairs: true, centerStairs: true, cutaway: false, dimensions: false }, S.toggles || {});
toggleState.cutaway = false;
let carpetColour = S.carpet || CARPETS[0][1];
let curtainColour = S.curtain || CURTAINS[0][1];
let currentMood = S.mood || 'ceremony';
// Hall style: 'classic' (gold Malay pelamin, cream aisle) or 'garden' (English garden: ivory aisle, no pelamin)
const freshLayout = wantsCurrentLayout();     // set up the current ready-made hall on start?
let hallStyle = freshLayout || S.style === 'garden' ? 'garden' : 'classic';
const RUNNER_COLOURS = { classic: 0xe3cda8, garden: 0xdccfb8 };
let quality = S.quality || 'smooth';

let tried = new Set();
try { tried = new Set(JSON.parse(localStorage.getItem(TRIED_KEY) || '[]')); } catch { /* ignore */ }

// =============================================================================
// 2. RENDERER, CAMERA, CONTROLS, EFFECTS
// =============================================================================
const container = $('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14110e);
scene.fog = new THREE.FogExp2(0x1a1612, 0.0038);

const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 400);
// Lens close to the human eye: ~40° on wide screens (50° would act like a wide-angle lens), 52° on phones.
// Walking uses a wider, natural field of view (like your own eyes) so you take in more of the room.
let wideLens = false;
function fitLens() {
  camera.fov = wideLens ? (camera.aspect >= 1 ? 60 : 70) : (camera.aspect >= 1 ? 40 : 52);
  camera.updateProjectionMatrix();
}
fitLens();
camera.position.set(0, 2.25, 29);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// Shadows are only re-drawn when something changes (moving the view, adding or moving a piece)
renderer.shadowMap.autoUpdate = false;
const markShadows = () => { renderer.shadowMap.needsUpdate = true; wake(); };
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
container.appendChild(renderer.domElement);

const pmrem = new THREE.PMREMGenerator(renderer);
const roomEnv = new RoomEnvironment();
scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
scene.environmentIntensity = 0.45;
roomEnv.dispose();

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.maxDistance = 200;
controls.minDistance = 1.2;
controls.maxPolarAngle = Math.PI * 0.495;
controls.target.set(0, 2.2, 6);
controls.update();

// Post-processing: gentle bloom on lights and candle flames ("Best look")
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.22, 0.4, 1.8);
composer.addPass(bloom);
composer.addPass(new OutputPass());

let pixelRatio = 1;
function setPixelRatio(pr) {
  pixelRatio = pr;
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight);
  composer.setPixelRatio(pr);
  composer.setSize(innerWidth, innerHeight);
}
// "Smooth" (the default) keeps the same hall but uses fewer lights, simpler far-away flowers,
// plainer fabric shine, and rests when nothing moves.
const isLite = () => quality !== 'high';
function applyQuality() {
  const lite = isLite();
  setPixelRatio(Math.min(devicePixelRatio, lite ? 1.5 : 2));
  document.body.classList.toggle('lite', lite);
  const size = lite ? 2048 : 4096;
  keyLight.shadow.mapSize.set(size, size);
  keyLight.shadow.map?.dispose(); keyLight.shadow.map = null;
  pelaminSpot.castShadow = !lite;
  stageWarm2.visible = stageWarm3.visible = !lite;
  lightPool.forEach((l, i) => { l.visible = !lite || i < 2; });
  setLightingMood(currentMood, true);
  scene.traverse(simplifyMaterial);
  if (hallRoot.children.length) populateBuiltInModels();
  if (placed.length && placed[0].userData.lite !== lite) { deselect(); loadItems(snapshotItems()); }   // rebuild the pieces for this quality
  markShadows(); wake();
  document.querySelectorAll('#qualitySeg button').forEach(b => b.classList.toggle('on', b.dataset.q === quality));
}
// Fabric sheen and lacquer are the costliest part of a material: switch them off in Smooth
function simplifyMaterial(o) {
  if (!o.isMesh) return;
  for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
    if (!m.isMeshPhysicalMaterial) continue;
    const u = m.userData;
    if (u.sheen0 == null) { u.sheen0 = m.sheen; u.coat0 = m.clearcoat; }
    const sheen = isLite() ? 0 : u.sheen0, coat = isLite() ? 0 : u.coat0;
    if (m.sheen !== sheen || m.clearcoat !== coat) { m.sheen = sheen; m.clearcoat = coat; m.needsUpdate = true; }
  }
}
// Still objects don't need their position worked out again every frame
function freeze(root) {
  root.traverse(o => { o.updateMatrix(); if (!o.userData.flame || isLite()) o.matrixAutoUpdate = false; });
}

// Rest when nothing changes (Smooth only): touching, moving or any change wakes the picture up
let awakeUntil = 0;
function wake(ms = 1200) { awakeUntil = Math.max(awakeUntil, performance.now() + ms); }
for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown', 'click', 'resize', 'input']) addEventListener(ev, () => wake(), { capture: true, passive: true });
document.addEventListener('visibilitychange', () => wake());
let lastPose = '', lastDrawn = 0;
function shouldDraw(now) {
  const p = camera.position, q = camera.quaternion;
  const pose = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)},${q.x.toFixed(5)},${q.y.toFixed(5)},${q.z.toFixed(5)},${camera.fov}`;
  const moved = pose !== lastPose;
  lastPose = pose;
  if (!isLite() || moved || now < awakeUntil || now - lastDrawn > 500) return true;
  return false;
}

// Too slow on this device? Lower the sharpness one small step at a time
let slowSum = 0, slowCount = 0, lastFrameAt = 0, slowHint = false;
function watchSpeed(now) {
  const gap = now - lastFrameAt;
  lastFrameAt = now;
  if (gap > 250 || now < 6000 || document.hidden) { slowSum = slowCount = 0; return; }   // resting, loading or in the background
  slowSum += gap;
  if (++slowCount < 45) return;
  const avg = slowSum / slowCount;
  slowSum = slowCount = 0;
  if (avg < 29) return;
  if (pixelRatio > 0.9) setPixelRatio(Math.max(0.85, pixelRatio * 0.85));
  else if (!isLite() && !slowHint) {
    slowHint = true;
    toast('Feels slow on this device?', 'Make it smooth', () => { quality = 'smooth'; applyQuality(); scheduleSave(); });
  }
}

// =============================================================================
// 3. MATERIALS & TEXTURES
// =============================================================================
const texLoader = new THREE.TextureLoader();
texLoader.setCrossOrigin('anonymous');
const PH_TEX = 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/';
function tiled(url, rx, ry, color = true) {
  const t = texLoader.load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const wallDiff = tiled(PH_TEX + 'beige_wall_001/beige_wall_001_diff_1k.jpg', 18, 2);
const wallNorm = tiled(PH_TEX + 'beige_wall_001/beige_wall_001_nor_gl_1k.jpg', 18, 2, false);
const wallRough = tiled(PH_TEX + 'beige_wall_001/beige_wall_001_rough_1k.jpg', 18, 2, false);
const fabricNorm = tiled(PH_TEX + 'fabric_pattern_07/fabric_pattern_07_nor_gl_1k.jpg', 18, 80, false);
const fabricRough = tiled(PH_TEX + 'fabric_pattern_07/fabric_pattern_07_rough_1k.jpg', 18, 80, false);
const aisleNorm = tiled(PH_TEX + 'fabric_pattern_07/fabric_pattern_07_nor_gl_1k.jpg', 4, 70, false);

// Soft patterned carpet (subtle medallions so it reads as real wool, not flat paint)
function carpetPatternTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const g = 225 + Math.random() * 30;
    x.fillStyle = `rgba(${g},${g},${g},0.35)`;
    x.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  x.strokeStyle = 'rgba(255,236,190,0.0)';
  x.strokeStyle = 'rgba(0,0,0,0.10)';
  x.lineWidth = 3;
  for (const [cx, cy] of [[128, 128], [384, 384], [384, 128], [128, 384]]) {
    x.beginPath(); x.ellipse(cx, cy, 70, 70, 0, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.moveTo(cx, cy - 92); x.lineTo(cx + 92, cy); x.lineTo(cx, cy + 92); x.lineTo(cx - 92, cy); x.closePath(); x.stroke();
    x.beginPath(); x.ellipse(cx, cy, 24, 24, 0, 0, Math.PI * 2); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const carpetTex = carpetPatternTexture();

function ceilingTexture(w, l) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#ece8e0'; x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 3600; i++) {
    const g = 170 + Math.floor(Math.random() * 40);
    x.fillStyle = `rgba(${g},${g},${g - 5},0.25)`;
    x.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  x.strokeStyle = '#c4c0b6'; x.lineWidth = 5;
  for (let i = 0; i <= 512; i += 128) {
    x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 512); x.stroke();
    x.beginPath(); x.moveTo(0, i); x.lineTo(512, i); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(Math.max(4, Math.round(w / 2)), Math.max(8, Math.round(l / 2)));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function curtainTextures(w) {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d');
  const b = document.createElement('canvas'); b.width = b.height = 512;
  const bx = b.getContext('2d');
  const folds = 26;
  for (let i = 0; i < 512; i++) {
    const v = (Math.sin((i / 512) * Math.PI * 2 * folds) + Math.sin((i / 512) * Math.PI * 4 * folds) * 0.22) * 0.5 + 0.5;
    const r = Math.round(214 + v * 34), g = Math.round(210 + v * 34), bl = Math.round(202 + v * 32);
    const grad = x.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, `rgb(${r - 16},${g - 16},${bl - 14})`);
    grad.addColorStop(0.55, `rgb(${r},${g},${bl})`);
    grad.addColorStop(1, `rgb(${Math.min(255, r + 8)},${Math.min(255, g + 3)},${bl - 8})`);
    x.fillStyle = grad; x.fillRect(i, 0, 1, 512);
    const bv = Math.round(v * 255);
    bx.fillStyle = `rgb(${bv},${bv},${bv})`; bx.fillRect(i, 0, 1, 512);
  }
  const rep = Math.max(2, Math.round(w / 5));
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(rep, 1); map.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(b);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping; bump.repeat.set(rep, 1);
  return { map, bump };
}

function goldCarvedTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(256, 256, 40, 256, 256, 360);
  g.addColorStop(0, '#ffd984'); g.addColorStop(0.55, '#d59930'); g.addColorStop(1, '#986314');
  x.fillStyle = g; x.fillRect(0, 0, 512, 512);
  x.strokeStyle = 'rgba(255,245,205,0.42)'; x.lineWidth = 3;
  for (let y = 0; y <= 512; y += 64) for (let i = 0; i <= 512; i += 64) {
    x.beginPath(); x.arc(i, y, 22, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.moveTo(i - 32, y); x.lineTo(i, y - 32); x.lineTo(i + 32, y); x.lineTo(i, y + 32); x.closePath(); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 1.4); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function stageSkirtTexture(w) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#f2ede3'; x.fillRect(0, 0, 512, 256);
  x.strokeStyle = '#c8baa0'; x.lineWidth = 8; x.strokeRect(14, 14, 484, 228);
  x.strokeStyle = '#bba887'; x.lineWidth = 4;
  for (let i = 64; i <= 448; i += 64) {
    x.beginPath(); x.arc(i, 128, 22, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.moveTo(i, 60); x.lineTo(i + 24, 128); x.lineTo(i, 196); x.lineTo(i - 24, 128); x.closePath(); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.repeat.set(Math.max(4, Math.round(w / 2.5)), 1); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const goldCarvedTex = goldCarvedTexture();
const wallMat = new THREE.MeshStandardMaterial({ color: 0xf4f0e8, map: wallDiff, normalMap: wallNorm, normalScale: new THREE.Vector2(0.45, 0.45), roughnessMap: wallRough, roughness: 0.9 });
const panelWallMat = new THREE.MeshStandardMaterial({ color: 0xe6e0d5, normalMap: wallNorm, normalScale: new THREE.Vector2(0.25, 0.25), roughness: 0.82 });
const carpetMat = new THREE.MeshPhysicalMaterial({ color: carpetColour, map: carpetTex, normalMap: fabricNorm, normalScale: new THREE.Vector2(0.8, 0.8), roughnessMap: fabricRough, roughness: 0.95, sheen: 0.5, sheenRoughness: 0.8, sheenColor: 0x8899bb });
const creamCarpetMat = new THREE.MeshPhysicalMaterial({ color: 0xe3cda8, normalMap: aisleNorm, normalScale: new THREE.Vector2(0.65, 0.65), roughness: 0.92, sheen: 0.4, sheenColor: 0xffffff });
const runnerMat = creamCarpetMat.clone();   // aisle runner + stair treads (colour follows the hall style)
const brassMat = new THREE.MeshPhysicalMaterial({ color: 0xdcb46e, roughness: 0.26, metalness: 1 });
const antiqueGoldMat = new THREE.MeshPhysicalMaterial({ color: 0xa88438, roughness: 0.34, metalness: 1 });
const darkWoodMat = new THREE.MeshPhysicalMaterial({ color: 0x462d1e, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.25 });
const whiteSilkMat = new THREE.MeshPhysicalMaterial({ color: 0xf7f3ea, roughness: 0.65, sheen: 0.8, sheenRoughness: 0.4, sheenColor: 0xffffff });
const ledMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3e6, emissiveIntensity: 1.9 });
const stepLedMat = new THREE.MeshStandardMaterial({ color: 0xffe4a8, emissive: 0xffb84d, emissiveIntensity: 1.6 });
let curtainMat = null;

// =============================================================================
// 4. LIGHTS
// =============================================================================
const ambientLight = new THREE.AmbientLight(0xfff8ee, 0.3);
const hemiLight = new THREE.HemisphereLight(0xf6f2ea, 0x3b302a, 0.45);
scene.add(ambientLight, hemiLight);

const keyLight = new THREE.DirectionalLight(0xfff1dc, 0.8);
keyLight.position.set(8, 18, 30);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 2;
keyLight.shadow.camera.far = 120;
keyLight.shadow.bias = -0.0003;
keyLight.shadow.normalBias = 0.02;
keyLight.shadow.radius = 4;
scene.add(keyLight, keyLight.target);

const pelaminSpot = new THREE.SpotLight(0xffcb74, 110, 32, Math.PI / 4, 0.65, 1.4);
pelaminSpot.castShadow = true;
pelaminSpot.shadow.mapSize.set(1024, 1024);
pelaminSpot.shadow.bias = -0.0004;
scene.add(pelaminSpot, pelaminSpot.target);

const stageWarm1 = new THREE.PointLight(0xffae3d, 38, 20, 1.5);
const stageWarm2 = new THREE.PointLight(0xffcc7a, 24, 18, 1.5);
const stageWarm3 = new THREE.PointLight(0xffcc7a, 24, 18, 1.5);
scene.add(stageWarm1, stageWarm2, stageWarm3);

const hallFillGroup = new THREE.Group();
scene.add(hallFillGroup);
let hallFillLights = [];

// A small pool of lights shared by candles, chandeliers and uplights the user places.
// (A fixed count means adding a lamp never makes the scene stutter.)
const LIGHT_POOL_SIZE = 8;
const lightPool = [];
for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
  const l = new THREE.PointLight(0xffc98a, 0, 7, 2);
  scene.add(l);
  lightPool.push(l);
}

// The sun's shadow box covers the whole hall, so shadows never need re-drawing while you move around
let lastShadowFit = '';
function fitKeyShadow() {
  const { length: L, width: W, height: H } = HALL;
  const key = `${L},${W},${H}`;
  if (key === lastShadowFit) return;
  lastShadowFit = key;
  markShadows();
  const sc = keyLight.shadow.camera;
  const far = 1.2 + L / 50;
  keyLight.target.position.set(0, 0, L / 2);
  keyLight.position.set(10 * far, 22 * far, L / 2 + 18 * far);
  sc.right = L * 0.245 + W * 0.44 + 1; sc.left = -sc.right;
  sc.top = L * 0.32 + W * 0.18 + H * 0.69 + 1; sc.bottom = -(L * 0.32 + W * 0.18 + 1);
  sc.far = 30 * far * 2;
  sc.updateProjectionMatrix();
}

// =============================================================================
// 5. HALL BUILDER (rebuilt whenever the size changes)
// =============================================================================
const hallRoot = new THREE.Group();
scene.add(hallRoot);
let structureGroup, ceilingGroup, sideStairsGroup, centerStairsGroup, weddingDecorGroup, realModelsGroup, dimensionsGroup;
let dimensionLabels = [];
const labelsLayer = $('labels-layer');
const dummy = new THREE.Object3D();

function createStaircase({ width, height, depth, steps, withHandrails = true }) {
  const group = new THREE.Group();
  const stepH = height / steps, stepD = depth / steps;
  const riserMat = new THREE.MeshStandardMaterial({ color: 0xcab699, roughness: 0.82 });
  for (let i = 0; i < steps; i++) {
    const h = height - i * stepH;
    const s = new THREE.Mesh(new THREE.BoxGeometry(width, h, stepD + 0.01), [riserMat, riserMat, runnerMat, riserMat, riserMat, riserMat]);
    s.position.set(0, h / 2, stepD * i + stepD / 2);
    s.castShadow = s.receiveShadow = true;
    group.add(s);
    const nosing = new THREE.Mesh(new THREE.BoxGeometry(width + 0.02, 0.028, 0.04), brassMat);
    nosing.position.set(0, h + 0.005, stepD * (i + 1) - 0.01);
    group.add(nosing);
    const led = new THREE.Mesh(new THREE.BoxGeometry(width - 0.16, 0.015, 0.015), stepLedMat);
    led.position.set(0, h - 0.022, stepD * (i + 1) + 0.008);
    group.add(led);
  }
  if (withHandrails) {
    const railLen = Math.hypot(depth, height), railAngle = Math.atan2(height, depth);
    for (const side of [-1, 1]) {
      const x = side * (width / 2 - 0.07);
      for (const ps of [{ z: 0.1, y: height }, { z: depth * 0.5, y: height * 0.5 }, { z: depth - 0.1, y: 0.1 }]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.92, 12), brassMat);
        post.position.set(x, ps.y + 0.46, ps.z); post.castShadow = true; group.add(post);
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 12), brassMat);
        ball.position.set(x, ps.y + 0.94, ps.z); group.add(ball);
      }
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, railLen + 0.12, 12), brassMat);
      rail.position.set(x, height / 2 + 0.92, depth / 2); rail.rotation.x = Math.PI / 2 + railAngle; rail.castShadow = true; group.add(rail);
      const mid = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, railLen, 10), brassMat);
      mid.position.set(x, height / 2 + 0.5, depth / 2); mid.rotation.x = Math.PI / 2 + railAngle; group.add(mid);
    }
  }
  return group;
}

function createTieredUmbrella() {
  const g = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x221913, roughness: 0.42, metalness: 0.45 });
  const canopy = new THREE.MeshPhysicalMaterial({ color: 0xc29732, roughness: 0.3, metalness: 0.85, side: THREE.DoubleSide });
  const fringe = new THREE.MeshStandardMaterial({ color: 0x7c5d1c, roughness: 0.5, metalness: 0.55 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.044, 3.7, 12), poleMat);
  pole.position.y = 1.85; pole.castShadow = true; g.add(pole);
  for (const t of [{ y: 2.28, r: 0.72, h: 0.28 }, { y: 2.92, r: 0.56, h: 0.25 }, { y: 3.48, r: 0.41, h: 0.22 }]) {
    const pts = [new THREE.Vector2(0.035, t.h), new THREE.Vector2(t.r * 0.35, t.h * 0.72), new THREE.Vector2(t.r * 0.75, t.h * 0.32), new THREE.Vector2(t.r, 0), new THREE.Vector2(t.r * 1.03, -0.05)];
    const dome = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), canopy);
    dome.position.y = t.y; dome.castShadow = true; g.add(dome);
    for (let b = 0; b < 14; b++) {
      const a = (b / 14) * Math.PI * 2;
      const bead = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.09, 6), fringe);
      bead.rotation.x = Math.PI; bead.position.set(Math.cos(a) * t.r, t.y - 0.09, Math.sin(a) * t.r); g.add(bead);
    }
  }
  const fin = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0.06, 0), new THREE.Vector2(0.08, 0.08), new THREE.Vector2(0.035, 0.16), new THREE.Vector2(0.048, 0.22), new THREE.Vector2(0, 0.44)], 12), brassMat);
  fin.position.y = 3.7; g.add(fin);
  return g;
}

function rebuildHall() {
  if (planMode) setTimeout(buildPlanOverlay, 0);
  hallRoot.clear();
  hallFillGroup.clear();
  hallFillLights = [];
  labelsLayer.innerHTML = '';
  dimensionLabels = [];

  const structure = new THREE.Group();
  structureGroup = structure;
  ceilingGroup = new THREE.Group();
  sideStairsGroup = new THREE.Group();
  centerStairsGroup = new THREE.Group();
  weddingDecorGroup = new THREE.Group();
  realModelsGroup = new THREE.Group();
  dimensionsGroup = new THREE.Group();
  hallRoot.add(structure, ceilingGroup, sideStairsGroup, centerStairsGroup, weddingDecorGroup, realModelsGroup, dimensionsGroup);

  const W = HALL.width, L = HALL.length, H = HALL.height;
  const SL = Math.min(HALL.stageLength, L - 10), SH = HALL.stageHeight;
  const stairDepth = Math.max(1.6, SH * 1.85);
  HALL.stairDepth = stairDepth;
  const stairSteps = Math.max(4, Math.round(SH / 0.2));
  const aisleW = Math.min(HALL.aisleWidth, W * 0.28);

  $('brandSub').textContent = `${L} × ${W} m · stage ${SL} m`;

  wallDiff.repeat.set(Math.max(4, Math.round(L / 5.5)), Math.max(1, Math.round(H / 4)));
  wallNorm.repeat.copy(wallDiff.repeat);
  wallRough.repeat.copy(wallDiff.repeat);
  fabricNorm.repeat.set(Math.max(4, Math.round(W * 0.9)), Math.max(8, Math.round(L * 0.8)));
  fabricRough.repeat.copy(fabricNorm.repeat);
  carpetTex.repeat.set(Math.max(4, Math.round(W / 1.6)), Math.max(8, Math.round(L / 1.6)));   // one tile ≈ 1.6 m, like a real banquet carpet

  pelaminSpot.position.set(0, Math.min(H - 0.6, SH + 5.8), SL + 1.5);
  pelaminSpot.target.position.set(0, SH + 0.8, Math.min(3.8, SL * 0.45));
  stageWarm1.position.set(0, Math.min(H - 1.2, SH + 2.8), Math.min(3.8, SL * 0.45));
  stageWarm2.position.set(-Math.min(W * 0.28, 5.8), Math.min(H - 1.2, SH + 2.5), Math.min(5.2, SL * 0.55));
  stageWarm3.position.set(Math.min(W * 0.28, 5.8), Math.min(H - 1.2, SH + 2.5), Math.min(5.2, SL * 0.55));

  const fillStep = Math.max(14, Math.round(L / 5.5));
  for (let z = SL + 10; z <= L - 6; z += fillStep) {
    const pl = new THREE.PointLight(0xf4f8ff, 26, Math.max(32, W * 1.8), 1.45);
    pl.position.set(0, H - 0.85, z);
    hallFillGroup.add(pl);
    hallFillLights.push(pl);
  }

  // Floor
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, L), carpetMat);
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, L / 2); floor.receiveShadow = true;
  structure.add(floor);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(260, L * 2.4), Math.max(260, L * 2.4)), new THREE.MeshStandardMaterial({ color: 0x15120f, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(0, -0.05, L / 2);
  structure.add(ground);

  // Walls, baseboards, crown moulding
  const baseboardMat = new THREE.MeshStandardMaterial({ color: 0x352a23, roughness: 0.65 });
  for (const side of [-1, 1]) {
    // One-sided walls: solid from inside, see-through from outside, so nothing blocks the view from above
    const w = new THREE.Mesh(new THREE.PlaneGeometry(L, H), wallMat);
    w.rotation.y = -side * Math.PI / 2;
    w.position.set(side * W / 2, H / 2, L / 2); w.receiveShadow = true; structure.add(w);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.24, L), baseboardMat);
    base.position.set(side * (W / 2 - 0.04), 0.12, L / 2); structure.add(base);
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, L), panelWallMat);
    crown.position.set(side * (W / 2 - 0.09), H - 0.11, L / 2); structure.add(crown);
  }
  const endGeo = new THREE.PlaneGeometry(W, H);
  const back = new THREE.Mesh(endGeo, wallMat); back.position.set(0, H / 2, 0); structure.add(back);
  const front = new THREE.Mesh(endGeo, wallMat); front.position.set(0, H / 2, L); front.rotation.y = Math.PI; structure.add(front);

  // Entrance doors
  const doorH = Math.min(3.6, H - 0.8);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(4.8, doorH + 0.2, 0.48), brassMat);
  frame.position.set(0, (doorH + 0.2) / 2, L - 0.02); structure.add(frame);
  for (const side of [-1, 1]) {
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(2.15, doorH, 0.52), darkWoodMat);
    leaf.position.set(side * 1.12, doorH / 2, L - 0.02); structure.add(leaf);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.62, 10), brassMat);
    handle.position.set(side * 0.22, 1.35, L - 0.3); structure.add(handle);
  }

  // Pilasters and wall sconces every 10 m
  const pilGeo = new THREE.BoxGeometry(0.45, H, 0.7);
  const sconceMat = new THREE.MeshStandardMaterial({ color: 0xfff0d4, emissive: 0xffb84d, emissiveIntensity: 1.4, roughness: 0.3 });
  for (let z = 10; z <= L - 8; z += 10) {
    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(pilGeo, panelWallMat);
      p.position.set(side * (W / 2 - 0.16), H / 2, z); p.castShadow = p.receiveShadow = true; structure.add(p);
      const inlay = new THREE.Mesh(new THREE.BoxGeometry(0.04, H - 0.6, 0.08), brassMat);
      inlay.position.set(side * (W / 2 - 0.4), H / 2, z); structure.add(inlay);
      const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.55, 16), sconceMat);
      sc.position.set(side * (W / 2 - 0.48), Math.min(3.9, H * 0.55), z); structure.add(sc);
    }
  }

  // Side exits
  const exitMat = new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 1.2 });
  for (const z of (L > 50 ? [Math.round(L * 0.35), Math.round(L * 0.68)] : [Math.round(L * 0.55)])) {
    for (const side of [-1, 1]) {
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.4, 1.8), darkWoodMat);
      d.position.set(side * (W / 2 - 0.04), 1.2, z); structure.add(d);
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.55), exitMat);
      s.position.set(side * (W / 2 - 0.08), 2.75, z); structure.add(s);
    }
  }

  // Stage
  const skirtTex = stageSkirtTexture(W);
  const skirtMat = new THREE.MeshStandardMaterial({ map: skirtTex, bumpMap: skirtTex, bumpScale: 0.025, roughness: 0.68 });
  const stage = new THREE.Mesh(new THREE.BoxGeometry(W, SH, SL), [wallMat, wallMat, creamCarpetMat, wallMat, skirtMat, wallMat]);
  stage.position.set(0, SH / 2, SL / 2); stage.receiveShadow = stage.castShadow = true;
  structure.add(stage);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(W, 0.07, 0.12), brassMat);
  lip.position.set(0, SH - 0.02, SL + 0.04); structure.add(lip);

  // Stairs
  const sideW = Math.min(2.3, W * 0.12);
  for (const side of [-1, 1]) {
    const st = createStaircase({ width: sideW, height: SH, depth: stairDepth, steps: stairSteps });
    st.position.set(side * (W / 2 - sideW / 2 - 0.12), 0, SL);
    sideStairsGroup.add(st);
  }
  const cs = createStaircase({ width: aisleW, height: SH, depth: stairDepth, steps: stairSteps, withHandrails: false });
  cs.position.set(0, 0, SL);
  centerStairsGroup.add(cs);

  // Ceiling + LED panels
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, L), new THREE.MeshStandardMaterial({ map: ceilingTexture(W, L), roughness: 0.9 }));
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0, H, L / 2);
  ceilingGroup.add(ceil);
  const cols = Math.max(2, Math.round(W / 5)), rows = Math.max(4, Math.round(L / 5.5));
  const frameInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.62, 0.08, 0.56), new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.5, metalness: 0.4 }), cols * rows);
  const ledInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.48, 0.04, 0.42), ledMat, cols * rows);
  let li = 0;
  for (let r = 0; r < rows; r++) {
    const z = 3.5 + (r / Math.max(1, rows - 1)) * (L - 7);
    for (let c = 0; c < cols; c++) {
      const x = -W / 2 + (W / (cols + 1)) * (c + 1);
      dummy.position.set(x, H - 0.01, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
      frameInst.setMatrixAt(li, dummy.matrix);
      dummy.position.y = H - 0.045; dummy.updateMatrix();
      ledInst.setMatrixAt(li, dummy.matrix);
      li++;
    }
  }
  ceilingGroup.add(frameInst, ledInst);

  // ---- Built-in wedding decor ----
  runnerMat.color.setHex(RUNNER_COLOURS[hallStyle]);
  const classicOnly = new THREE.Group();   // gold pelamin, crests, umbrellas: hidden in the garden style
  classicOnly.visible = hallStyle === 'classic';
  weddingDecorGroup.add(classicOnly);
  const ct = curtainTextures(W);
  const cg = new THREE.PlaneGeometry(W - 0.1, H - 0.04, Math.min(120, Math.round(W * 5)), 1);
  const pa = cg.attributes.position;
  for (let i = 0; i < pa.count; i++) pa.setZ(i, Math.sin(pa.getX(i) * 7.5) * 0.075);
  cg.computeVertexNormals();
  curtainMat = new THREE.MeshPhysicalMaterial({ color: curtainColour, map: ct.map, bumpMap: ct.bump, bumpScale: 0.04, roughness: 0.85, sheen: 0.6, sheenRoughness: 0.5, sheenColor: 0xffffff, side: THREE.DoubleSide });
  const curtain = new THREE.Mesh(cg, curtainMat);
  curtain.position.set(0, H / 2, 0.3); curtain.receiveShadow = true;
  weddingDecorGroup.add(curtain);

  for (const f of [-0.36, -0.14, 0.14, 0.36]) {
    const crest = new THREE.Group();
    crest.position.set(f * W, H - 0.28, 0.42);
    const fan = new THREE.Mesh(new THREE.ConeGeometry(0.72, 0.56, 7), antiqueGoldMat);
    fan.rotation.x = Math.PI; fan.scale.set(1.25, 1, 0.22); crest.add(fan);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), brassMat);
    gem.position.set(0, -0.05, 0.14); crest.add(gem);
    classicOnly.add(crest);
  }

  const aisleLen = Math.max(2, L - SL - stairDepth);
  const runner = new THREE.Mesh(new THREE.PlaneGeometry(aisleW, aisleLen), runnerMat);
  runner.rotation.x = -Math.PI / 2; runner.position.set(0, 0.016, SL + stairDepth + aisleLen / 2); runner.receiveShadow = true;
  weddingDecorGroup.add(runner);
  for (const side of [-1, 1]) {
    const border = new THREE.Mesh(new THREE.PlaneGeometry(0.08, aisleLen), brassMat);
    border.rotation.x = -Math.PI / 2; border.position.set(side * (aisleW / 2 - 0.04), 0.019, SL + stairDepth + aisleLen / 2);
    classicOnly.add(border);
  }

  // Pelamin backdrop
  const pel = new THREE.Group();
  const pelZ = Math.min(2.5, SL * 0.28);
  pel.position.set(0, SH, pelZ);
  pel.scale.setScalar(Math.max(0.55, Math.min(1, (H - SH - 0.5) / 5.7, (W - 3) / 12.6)));
  classicOnly.add(pel);
  const goldBackMat = new THREE.MeshStandardMaterial({ map: goldCarvedTex, bumpMap: goldCarvedTex, bumpScale: 0.03, emissive: 0xc27b14, emissiveIntensity: 0.35, roughness: 0.42, metalness: 0.5 });
  const pb = new THREE.Mesh(new THREE.BoxGeometry(12.4, 3.85, 0.28), goldBackMat);
  pb.position.set(0, 1.925, 0); pb.castShadow = pb.receiveShadow = true; pel.add(pb);
  const centre = new THREE.Mesh(new THREE.BoxGeometry(2.65, 3.65, 0.36), new THREE.MeshStandardMaterial({ map: goldCarvedTex, color: 0xffdf99, emissive: 0xa86c16, emissiveIntensity: 0.28, roughness: 0.38, metalness: 0.55 }));
  centre.position.set(0, 1.825, 0.24); pel.add(centre);
  const slatMat = new THREE.MeshStandardMaterial({ color: 0x6f5542, roughness: 0.58, metalness: 0.22 });
  for (const side of [-1, 1]) {
    const col = new THREE.Group();
    col.position.set(side * 3.1, 0, 0.48);
    const core = new THREE.Mesh(new THREE.BoxGeometry(1.5, 3.88, 0.48), whiteSilkMat);
    core.position.y = 1.94; core.castShadow = true; col.add(core);
    for (let s = -4; s <= 4; s++) {
      const fl = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 3.84, 8), slatMat);
      fl.position.set(s * 0.16, 1.94, 0.25); col.add(fl);
    }
    const capT = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.12, 0.62), brassMat); capT.position.y = 3.92; col.add(capT);
    const capB = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.14, 0.62), brassMat); capB.position.y = 0.07; col.add(capB);
    pel.add(col);
    const swag = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 5.55, 0.58), new THREE.Vector3(side * 0.65, 4.75, 0.68), new THREE.Vector3(side * 1.55, 4.18, 0.64), new THREE.Vector3(side * 2.45, 3.94, 0.58)]);
    const drape = new THREE.Mesh(new THREE.TubeGeometry(swag, 24, 0.24, 12, false), whiteSilkMat);
    drape.scale.set(1, 1, 0.45); drape.castShadow = true; pel.add(drape);
    const trim = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 5.38, 0.66), new THREE.Vector3(side * 0.68, 4.58, 0.74), new THREE.Vector3(side * 1.58, 4.02, 0.7), new THREE.Vector3(side * 2.45, 3.82, 0.64)]);
    pel.add(new THREE.Mesh(new THREE.TubeGeometry(trim, 20, 0.032, 8, false), brassMat));
  }
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9), whiteSilkMat);
  veil.position.set(0, 4.65, 0.42); pel.add(veil);
  const crown = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.62, 6), antiqueGoldMat);
  crown.scale.set(1.15, 1, 0.28); crown.position.set(0, 5.72, 0.65); pel.add(crown);

  const uStart = SL + stairDepth + 2.8;
  const uCount = Math.min(5, Math.max(2, Math.floor((L - uStart - 4) / 3.8)));
  for (let i = 0; i < uCount; i++) {
    for (const side of [-1, 1]) {
      const u = createTieredUmbrella();
      u.position.set(side * (aisleW / 2 + 0.48), 0, uStart + i * 3.8);
      classicOnly.add(u);
    }
  }

  // Measurement guides
  const lineMat = new THREE.LineBasicMaterial({ color: 0xe8c98a });
  const line = (a, b) => dimensionsGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)]), lineMat));
  line([W / 2 + 1.2, 0.25, 0], [W / 2 + 1.2, 0.25, L]);
  line([-W / 2, 0.25, L + 1.2], [W / 2, 0.25, L + 1.2]);
  line([-W / 2 - 1.2, 0.25, 0], [-W / 2 - 1.2, 0.25, SL]);
  line([-W / 2, SH + 0.18, SL + 0.15], [W / 2, SH + 0.18, SL + 0.15]);
  line([-W / 2 - 0.8, 0, SL], [-W / 2 - 0.8, H, SL]);
  for (const item of [
    { text: `Length ${L} m`, pos: new THREE.Vector3(W / 2 + 1.6, 0.9, L / 2) },
    { text: `Width ${W} m`, pos: new THREE.Vector3(0, 0.9, L + 1.6) },
    { text: `Stage ${SL} × ${W} m · ${SH} m high`, pos: new THREE.Vector3(0, SH + 1.0, SL + 0.2) },
    { text: `Ceiling ${H} m`, pos: new THREE.Vector3(-W / 2 - 1.0, H / 2, SL) }
  ]) {
    const el = document.createElement('div');
    el.className = 'dim-label';
    el.textContent = item.text;
    labelsLayer.appendChild(el);
    item.el = el;
    dimensionLabels.push(item);
  }

  // Walls, beams, lamps and steps: one mesh per material instead of hundreds of small ones
  for (const g of [structureGroup, ceilingGroup, sideStairsGroup, centerStairsGroup]) {
    const joined = bake(g, false, true);
    g.clear();
    g.add(...joined.children);
  }
  freeze(hallRoot);
  hallRoot.traverse(simplifyMaterial);
  applyToggles();
  populateBuiltInModels();
  setLightingMood(currentMood, true);
  // Keep placed pieces inside the new walls and hanging pieces at the new ceiling
  for (const w of placed) { clampToHall(w.userData.st); settleY(w); applyState(w); }
  updateSelectionVisual();
  markShadows();
}

function applyToggles() {
  markShadows();
  weddingDecorGroup.visible = toggleState.decor;
  realModelsGroup.visible = toggleState.decor;
  sideStairsGroup.visible = toggleState.sideStairs;
  centerStairsGroup.visible = toggleState.centerStairs;
  ceilingGroup.visible = !toggleState.cutaway;
  dimensionsGroup.visible = toggleState.dimensions;
}

// =============================================================================
// 6. BUILT-IN WEDDING DECOR (real plants, sofa and flowers)
// =============================================================================
const builtIn = { sofa: null, vaseFlowers: null, fern: null, shrub: null, pottedPlant: null };
const KHRONOS = 'https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Assets@main/Models/';

function spawnModel(template, targetH, pos, rotY = 0, useTrueSize = false) {
  const clone = template.clone(true);
  const box = new THREE.Box3().setFromObject(clone);
  const size = box.getSize(new THREE.Vector3());
  if (!useTrueSize) clone.scale.setScalar(targetH / Math.max(size.y, 0.001));
  const b2 = new THREE.Box3().setFromObject(clone);
  const c2 = b2.getCenter(new THREE.Vector3());
  const w = new THREE.Group();
  clone.position.set(-c2.x, -b2.min.y, -c2.z);
  w.add(clone);
  w.position.copy(pos);
  w.rotation.y = rotY;
  return w;
}

function populateBuiltInModels() {
  if (!realModelsGroup) return;
  markShadows();
  realModelsGroup.clear();
  const W = HALL.width, L = HALL.length, SL = HALL.stageLength, SH = HALL.stageHeight;
  const pelZ = Math.min(2.5, SL * 0.28);
  const aisleEnd = Math.min(L - 5, SL + HALL.stairDepth + 24);
  const half = HALL.aisleWidth / 2;
  const span = Math.min(W / 2 - 2.6, 7.6);
  const add = (o) => { realModelsGroup.add(o); freeze(o); };
  const classic = hallStyle === 'classic';

  if (classic && builtIn.sofa) {
    const s = spawnModel(builtIn.sofa, 0.98, new THREE.Vector3(0, SH, pelZ + 1.85));
    s.scale.set(1.22, 1.05, 1.05);
    add(s);
  }
  if (classic && builtIn.shrub) {
    for (let x = -span; x <= span; x += 1.65) {
      if (Math.abs(x) < 2.1) continue;
      add(spawnModel(builtIn.shrub, 0.85, new THREE.Vector3(x, SH, SL - 0.75), x * 1.3));
    }
    for (let z = SL + HALL.stairDepth + 1.8; z <= aisleEnd; z += 2.6) {
      for (const side of [-1, 1]) add(spawnModel(builtIn.shrub, 0.92, new THREE.Vector3(side * (half + 0.78), 0, z), z * 0.9));
    }
  }
  if (classic && builtIn.fern) {
    for (let z = SL + HALL.stairDepth + 1.0; z <= aisleEnd; z += 1.9) {
      for (const side of [-1, 1]) add(spawnModel(builtIn.fern, 0.78 + ((z * 17) % 3) * 0.08, new THREE.Vector3(side * (half + 0.42), 0, z), z * 1.1 + side));
    }
  }
  if (classic && builtIn.vaseFlowers) {
    const pedMat = new THREE.MeshPhysicalMaterial({ color: 0xf2ece1, roughness: 0.35, clearcoat: 0.4 });
    for (const side of [-1, 1]) {
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.65, 24), pedMat);
      ped.position.set(side * 2.15, SH + 0.325, pelZ + 2.1); ped.castShadow = true; add(ped);
      add(spawnModel(builtIn.vaseFlowers, 0.96, new THREE.Vector3(side * 2.15, SH + 0.65, pelZ + 2.1), side));
      add(spawnModel(builtIn.vaseFlowers, 0.92, new THREE.Vector3(side * 3.8, SH, SL - 0.8), side * 1.4));
    }
  }
  if (builtIn.pottedPlant && !isLite()) {      // very detailed scans: only in Best look
    for (const side of [-1, 1]) {
      add(spawnModel(builtIn.pottedPlant, 1.85, new THREE.Vector3(side * (W / 2 - 1.3), SH, 1.5), side));
      add(spawnModel(builtIn.pottedPlant, 1.9, new THREE.Vector3(side * 3.2, 0, L - 1.6), side * 2));
    }
  }
  realModelsGroup.visible = toggleState.decor;
  realModelsGroup.traverse(simplifyMaterial);
  markShadows();
  fetchBuiltIns();
}

function loadBuiltInAssets() {
  new RGBELoader().load('https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/ballroom_1k.hdr', hdr => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = pmrem.fromEquirectangular(hdr).texture;
    scene.environmentIntensity = 0.55;
    hdr.dispose();
    wake();
  });
}
// The built-in scanned models are big downloads: fetch each one only when this hall style shows it
const asked = new Set();
function fetchBuiltIns() {
  const jobs = {
    sofa: () => loadGLB(KHRONOS + 'GlamVelvetSofa/glTF-Binary/GlamVelvetSofa.glb', m => {
      if (!m.material || m.material.metalness > 0.5) return;
      m.material = m.material.clone(); m.material.color.setHex(0xefe6d3);
    }),
    vaseFlowers: () => loadGLB(KHRONOS + 'GlassVaseFlowers/glTF-Binary/GlassVaseFlowers.glb'),
    fern: () => loadPolyHaven('fern_02'),
    shrub: () => loadPolyHaven('shrub_01'),
    pottedPlant: () => loadPolyHaven('potted_plant_01')
  };
  const need = [...(hallStyle === 'classic' ? ['sofa', 'vaseFlowers', 'fern', 'shrub'] : []), ...(isLite() ? [] : ['pottedPlant'])].filter(k => !asked.has(k));
  if (!need.length) return;
  const pill = $('assetPill'), text = $('assetText');
  let done = 0;
  text.textContent = 'Loading real 3D models…';
  pill.classList.remove('hidden');
  const step = () => {
    if (++done < need.length) return;
    text.textContent = 'Real 3D models ready';
    setTimeout(() => pill.classList.add('hidden'), 1200);
  };
  for (const key of need) {
    asked.add(key);
    jobs[key]().then(root => { builtIn[key] = root; populateBuiltInModels(); step(); }, step);
  }
}

// =============================================================================
// 7. LIGHTING MOODS
// =============================================================================
const MOODS = {
  ceremony: { amb: 0.2, hemi: 0.32, key: 0.7, spot: 45, w1: 15, w2: 10, led: 1.7, fill: 18, exp: 0.88, fillCol: 0xf4f8ff, warmCol: 0xffcc7a, lamp: 1.1, env: 0.45 },
  bright: { amb: 0.55, hemi: 0.65, key: 1.0, spot: 30, w1: 10, w2: 8, led: 2.4, fill: 30, exp: 0.98, fillCol: 0xffffff, warmCol: 0xffe2b8, lamp: 0.6, env: 0.7 },
  gala: { amb: 0.08, hemi: 0.1, key: 0.15, spot: 42, w1: 12, w2: 8, led: 0.35, fill: 5, exp: 0.85, fillCol: 0xffd9a8, warmCol: 0xffb35c, lamp: 1.7, env: 0.3 },
  romantic: { amb: 0.14, hemi: 0.2, key: 0.3, spot: 40, w1: 14, w2: 11, led: 0.7, fill: 10, exp: 0.92, fillCol: 0xffc4d2, warmCol: 0xff9fb4, lamp: 1.5, env: 0.38 }
};
function setLightingMood(mood, silent = false) {
  const m = MOODS[mood] || MOODS.ceremony;
  currentMood = MOODS[mood] ? mood : 'ceremony';
  ambientLight.intensity = m.amb;
  hemiLight.intensity = m.hemi;
  keyLight.intensity = m.key;
  pelaminSpot.intensity = m.spot;
  stageWarm1.intensity = m.w1 * (isLite() ? 1.5 : 1);        // one stage lamp does the work of three in Smooth
  stageWarm2.intensity = stageWarm3.intensity = m.w2;
  stageWarm2.color.setHex(m.warmCol); stageWarm3.color.setHex(m.warmCol);
  ledMat.emissiveIntensity = m.led;
  hallFillLights.forEach(l => { l.intensity = m.fill; l.color.setHex(m.fillCol); });
  renderer.toneMappingExposure = m.exp;
  scene.environmentIntensity = m.env;
  document.querySelectorAll('[data-mood]').forEach(b => b.classList.toggle('active', b.dataset.mood === currentMood));
  if (!silent) { assignLights(true); scheduleSave(); }
}

// =============================================================================
// 8. WALK MODE (first-person, joystick, keyboard, gamepad)
// =============================================================================
let walkMode = false;
let fpYaw = 0, fpPitch = 0, fpSprint = false, joyX = 0, joyY = 0;
const walkVel = new THREE.Vector3();
let spotIndex = -1;
// Fly mode shares the walk controls (joystick, look, keys); see section 8c
let flyMode = false, flyRoll = 0, flyLift = 0, flyPath = null;

// Is this floor spot taken by a piece? (tables, walls, booths… you walk around them, not through)
const _inv = new THREE.Matrix4();
function localBoxOf(w) {
  if (w.userData.localBox || !w.userData.content) return w.userData.localBox;
  w.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(w.userData.content);
  w.userData.localBox = box.applyMatrix4(_inv.copy(w.matrixWorld).invert());
  return w.userData.localBox;
}
function blockedAt(x, z) {   // returns the piece in the way, or null
  const floor = getFloorHeightAt(x, z);
  for (const w of placed) {
    const { def, st } = w.userData;
    if (def.hang || def.walkThrough || def.flat || def.h < 0.25 || Math.abs(st.y - floor) > 0.9) continue;
    const b = localBoxOf(w);
    if (!b) continue;
    const dx = x - st.x, dz = z - st.z, c = Math.cos(st.r), sn = Math.sin(st.r);
    const lx = (dx * c - dz * sn) / st.s, lz = (dx * sn + dz * c) / st.s, pad = 0.26 / st.s;
    if (lx > b.min.x - pad && lx < b.max.x + pad && lz > b.min.z - pad && lz < b.max.z + pad) return w;
  }
  return null;
}

// "Next spot": hop to the best places to stand (each area of the event, or the classic views)
function walkSpots() {
  const names = (hallStyle === 'garden' && placed.length) ? Object.keys(gardenViews()) : ['aisle', 'stage', 'entrance'];
  return names.map(n => ({ n, v: preset(n), label: document.querySelector(`[data-view="${n}"] b`)?.textContent || n }));
}
function nextSpot() {
  const spots = walkSpots();
  spotIndex = (spotIndex + 1) % spots.length;
  const { v, label } = spots[spotIndex];
  const [x, , z] = v.pos, [tx, ty, tz] = v.target;
  camera.position.set(x, getFloorHeightAt(x, z) + 1.68, z);
  fpYaw = Math.atan2(-(tx - x), -(tz - z));
  fpPitch = THREE.MathUtils.clamp(Math.atan2(ty - 1.68, Math.hypot(tx - x, tz - z)), -0.5, 0.5);
  applyFP();
  walkVel.set(0, 0, 0);
  toast(label);
}
let lookId = null, lastLX = 0, lastLY = 0;

function setWalkMode(on) {
  if (flyMode) endFly();
  if (on && planMode) setPlanMode(false);
  if (on) setEditMode(false);
  walkMode = on;
  wideLens = on; fitLens();
  walkVel.set(0, 0, 0);
  stopTour();
  animState = null;
  deselect();
  closeSheet();
  controls.enabled = !on;
  $('walkBtn').classList.toggle('on', on);
  $('walkLbl').textContent = on ? 'Exit walk' : 'Walk';
  $('walk-hud').classList.toggle('active', on);
  $('nav').classList.toggle('hidden', on);
  if (on) {
    toggleState.cutaway = false;
    applyToggles();
    syncToggleChips();
    // Start like a guest: just inside the doors, looking down the aisle to the stage
    camera.position.set(0, 1.68, HALL.length - 2.4);
    fpYaw = 0; fpPitch = 0.02;
    applyFP();
    spotIndex = -1;
    toast('Walk in like a guest: use the circle to move, drag to look');
  } else {
    if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    controls.target.copy(camera.position).addScaledVector(dir, 14);
    controls.update();
  }
}
function applyFP() { camera.quaternion.setFromEuler(new THREE.Euler(fpPitch, fpYaw, flyMode ? flyRoll : 0, 'YXZ')); }

function getFloorHeightAt(x, z) {
  const SL = HALL.stageLength, SH = HALL.stageHeight, SD = HALL.stairDepth;
  if (z <= SL) return SH;
  if (z <= SL + SD) {
    const onCentre = toggleState.centerStairs && Math.abs(x) <= HALL.aisleWidth / 2 + 0.3;
    const onSide = toggleState.sideStairs && Math.abs(x) >= HALL.width / 2 - 2.6;
    if (onCentre || onSide) return Math.max(0, Math.min(SH, (1 - (z - SL) / SD) * SH));
  }
  return 0;
}

const joyZone = $('joystickZone'), joyKnob = $('joystickKnob');
let joyId = null, lookTap = null;
function updateJoy(cx, cy) {
  const r = joyZone.getBoundingClientRect();
  const max = r.width * 0.34;
  let dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
  const d = Math.hypot(dx, dy);
  if (d > max) { dx = dx / d * max; dy = dy / d * max; }
  joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  joyX = dx / max; joyY = dy / max;
}
joyZone.addEventListener('pointerdown', e => { e.stopPropagation(); joyId = e.pointerId; joyZone.setPointerCapture(e.pointerId); updateJoy(e.clientX, e.clientY); });
joyZone.addEventListener('pointermove', e => { if (e.pointerId === joyId) updateJoy(e.clientX, e.clientY); });
const resetJoy = e => { if (e.pointerId !== joyId) return; joyId = null; joyX = joyY = 0; joyKnob.style.transform = ''; };
joyZone.addEventListener('pointerup', resetJoy);
joyZone.addEventListener('pointercancel', resetJoy);

renderer.domElement.addEventListener('pointerdown', e => {
  if (!walkMode || document.pointerLockElement === renderer.domElement) return;
  lookId = e.pointerId; lastLX = e.clientX; lastLY = e.clientY;
  lookTap = { x: e.clientX, y: e.clientY, t: performance.now() };
});
addEventListener('pointermove', e => {
  if (!walkMode) return;
  if (document.pointerLockElement === renderer.domElement) {
    fpYaw -= e.movementX * 0.0022;
    fpPitch = THREE.MathUtils.clamp(fpPitch - e.movementY * 0.0022, -1.25, 1.25);
    applyFP();
  } else if (e.pointerId === lookId) {
    fpYaw -= (e.clientX - lastLX) * 0.0042;
    fpPitch = THREE.MathUtils.clamp(fpPitch - (e.clientY - lastLY) * 0.0042, -1.25, 1.25);
    if (flyPath && Math.hypot(e.clientX - lookTap.x, e.clientY - lookTap.y) > 8) flyPath = null;   // you take over
    lastLX = e.clientX; lastLY = e.clientY;
    applyFP();
  }
});
addEventListener('pointerup', e => {
  if (e.pointerId !== lookId) return;
  lookId = null;
  // Fly mode: a quick tap flies you to that spot
  if (flyMode && lookTap && performance.now() - lookTap.t < 300 && Math.hypot(e.clientX - lookTap.x, e.clientY - lookTap.y) < 8) flyToPoint(e);
});
addEventListener('pointercancel', e => { if (e.pointerId === lookId) lookId = null; });
$('lockMouseBtn').addEventListener('click', () => renderer.domElement.requestPointerLock?.());
$('sprintBtn').addEventListener('click', () => {
  fpSprint = !fpSprint;
  $('sprintBtn').classList.toggle('on', fpSprint);
  renderSpeedLabel();
  buzz();
});
function renderSpeedLabel() {
  $('sprintBtn').textContent = flyMode ? (fpSprint ? 'Flying fast' : 'Fly faster') : (fpSprint ? 'Walking faster' : 'Walk faster');
}
$('nextSpotBtn').addEventListener('click', () => { buzz(); nextSpot(); });
$('stageStepBtn').addEventListener('click', () => {
  camera.position.set(0, HALL.stageHeight + 1.68, Math.max(4.8, HALL.stageLength - 2.2));
  fpYaw = Math.PI; fpPitch = -0.04; applyFP(); buzz();
});
addEventListener('gamepadconnected', () => { $('walkHint').textContent = 'Controller connected · left stick to walk, right stick to look'; });

const keys = {};
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  keys[e.code] = true;
  if (e.code === 'KeyF' && !e.repeat && !e.metaKey && !e.ctrlKey) { setFlyMode(!flyMode); return; }
  if (flyMode && e.code === 'Space') e.preventDefault();
  if (walkMode) return;
  if (selected && (e.code === 'Delete' || e.code === 'Backspace')) { e.preventDefault(); doAction('remove'); }
  if (selected && e.code === 'KeyR') doAction(e.shiftKey ? 'rotL' : 'rotR');
  // Arrow keys nudge the selected piece 10 cm (50 cm with Shift), as seen on screen
  const nudge = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code];
  if (selected && nudge) {
    e.preventDefault();
    if (!e.repeat) pushHistory();
    nudgeSelected(nudge[0], nudge[1], e.shiftKey ? 0.5 : 0.1);
  }
  if (e.code === 'KeyP') setPlanMode(!planMode);
  if (e.code === 'Escape') { if (selected) deselect(); else setEditMode(false, { back: true }); closeSheet(); }
  if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') { e.preventDefault(); undo(); }
});
addEventListener('keyup', e => { keys[e.code] = false; });

// =============================================================================
// 8c. FLY MODE — glide through the hall like a small drone
// -----------------------------------------------------------------------------
// Joystick / W A S D flies where you look, hold Up / Down (or E / Q) for height,
// tap anywhere to fly there, or tap an area name. Fly up through the roof to see
// the whole hall; it lifts off by itself.
// =============================================================================
function setFlyMode(on) {
  if (on === flyMode) return;
  if (!on) { setWalkMode(false); return; }
  // Take off from the current view, so nothing jumps
  const from = camera.position.clone();
  const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  setWalkMode(true);
  $('walkBtn').classList.remove('on');
  $('walkLbl').textContent = 'Walk';
  flyMode = true; flyRoll = 0; flyLift = 0;
  camera.position.copy(from);
  fpYaw = e.y; fpPitch = THREE.MathUtils.clamp(e.x, -1.25, 1.25);
  applyFP();
  $('flyBtn').classList.add('on');
  $('flyLbl').textContent = 'Land';
  $('walk-hud').classList.add('flying');
  renderSpeedLabel();
  renderFlySpots();
  // First move: glide to the doors and look down the hall
  flyAlong(new THREE.Vector3(0, Math.min(2.9, HALL.height - 0.8), HALL.length - 3), new THREE.Vector3(0, HALL.stageHeight + 0.6, HALL.stageLength));
  toast('Flying: tap anywhere to fly there, drag to look');
}
function endFly() {
  flyMode = false; flyPath = null; flyLift = 0; flyRoll = 0;
  $('flyBtn').classList.remove('on');
  $('flyLbl').textContent = 'Fly';
  $('walk-hud').classList.remove('flying');
  renderSpeedLabel();
}
function renderFlySpots() {
  const box = $('flySpots');
  box.innerHTML = '';
  const spots = [...walkSpots(), { v: { pos: [HALL.width * 0.1, HALL.length * 0.62, HALL.length * 1.18], target: [0, 0, HALL.length * 0.54] }, label: 'From above' }];
  for (const { v, label } of spots) {
    const b = document.createElement('button');
    b.className = 'chip glass';
    b.textContent = label;
    b.addEventListener('click', () => {
      buzz();
      box.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c === b));
      flyAlong(new THREE.Vector3(...v.pos), new THREE.Vector3(...v.target));
    });
    box.appendChild(b);
  }
}
// Smooth flight to a point, turning to face `look` on the way (look = null keeps the heading)
function flyAlong(to, look = null) {
  const from = camera.position.clone();
  const path = { from, to, t: 0, yaw0: fpYaw, pitch0: fpPitch, yaw1: fpYaw, pitch1: fpPitch };
  if (look) {
    const d = look.clone().sub(to);
    path.yaw1 = Math.atan2(-d.x, -d.z);
    path.pitch1 = THREE.MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -1.25, 1.25);
  }
  const turn = path.yaw1 - path.yaw0;
  path.yaw1 = path.yaw0 + Math.atan2(Math.sin(turn), Math.cos(turn));          // shortest way round
  const dist = from.distanceTo(to);
  path.dur = reduceMotion ? 0.01 : THREE.MathUtils.clamp(dist / 7, 1.4, 5);
  // Rise a little on longer hops to clear the tables, but stay under the ceiling
  const room = HALL.height - 0.6 - Math.max(from.y, to.y);
  path.arc = Math.max(from.y, to.y) > HALL.height ? 0 : THREE.MathUtils.clamp(Math.min(dist * 0.1, room), 0, 1.4);
  walkVel.set(0, 0, 0);
  flyPath = path;
}
function flyToPoint(e) {
  const hit = pickSurface(e);
  if (!hit) return;
  const dir = hit.clone().sub(camera.position);
  const dist = dir.length();
  dir.normalize();
  // Stop a little before the thing you tapped, at a comfortable height
  const to = camera.position.clone().addScaledVector(dir, Math.max(0, dist - 2.2));
  to.y = THREE.MathUtils.clamp(to.y, getFloorHeightAt(to.x, to.z) + 1.5, HALL.height - 0.6);
  to.x = THREE.MathUtils.clamp(to.x, -HALL.width / 2 + 0.7, HALL.width / 2 - 0.7);
  to.z = THREE.MathUtils.clamp(to.z, 0.9, HALL.length - 0.7);
  buzz(8);
  // Face what you tapped, but only tilt down a little so the hall stays in view
  const flat = Math.hypot(hit.x - to.x, hit.z - to.z);
  flyAlong(to, flat > 0.5 ? new THREE.Vector3(hit.x, Math.max(hit.y, to.y - flat * 0.25), hit.z) : null);
}
function pickSurface(e) {
  const rc = new THREE.Raycaster();
  const r = renderer.domElement.getBoundingClientRect();
  rc.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const things = [structureGroup, centerStairsGroup, sideStairsGroup, ...piecesNearRay(rc.ray, placed.filter(p => !isOverhead(p.userData.def)))].filter(g => g?.visible);
  return rc.intersectObjects(things, true)[0]?.point || null;
}
function updateFly(dt, fwd, right, lift, fast) {
  const cur = camera.position;
  const moving = Math.hypot(fwd, right) > 0.02 || Math.abs(lift) > 0.02;
  if (moving) flyPath = null;
  if (flyPath) {
    const p = flyPath;
    p.t = Math.min(1, p.t + dt / p.dur);
    const k = p.t * p.t * p.t * (p.t * (p.t * 6 - 15) + 10);                   // very soft start and landing
    cur.lerpVectors(p.from, p.to, k);
    cur.y += Math.sin(k * Math.PI) * p.arc;
    if (lookId === null) { fpYaw = p.yaw0 + (p.yaw1 - p.yaw0) * k; fpPitch = p.pitch0 + (p.pitch1 - p.pitch0) * k; }
    flyRoll += (0 - flyRoll) * Math.min(1, dt * 4);
    applyFP();
    if (p.t >= 1) flyPath = null;
    return;
  }
  const len = Math.hypot(fwd, right);
  if (len > 1) { fwd /= len; right /= len; }
  const pace = (fast ? 9 : 3.6) * (cur.y > HALL.height ? 2 : 1);               // quicker when high above the hall
  const cp = Math.cos(fpPitch);
  const want = new THREE.Vector3(-Math.sin(fpYaw) * cp, Math.sin(fpPitch), -Math.cos(fpYaw) * cp).multiplyScalar(fwd * pace)
    .addScaledVector(new THREE.Vector3(Math.cos(fpYaw), 0, -Math.sin(fpYaw)), right * pace);
  want.y += lift * pace * 0.6;
  walkVel.lerp(want, 1 - Math.exp(-dt * 2.6));                                 // glides on after you let go
  cur.addScaledVector(walkVel, dt);
  // Stay inside the walls; above the roof there is room to look from further out
  const above = cur.y > HALL.height + 0.3;
  const m = above ? -14 : 0.6;
  const x = THREE.MathUtils.clamp(cur.x, -HALL.width / 2 + m, HALL.width / 2 - m);
  const z = THREE.MathUtils.clamp(cur.z, m, HALL.length - m);
  const outside = Math.abs(x) > HALL.width / 2 - 0.6 || z < 0.6 || z > HALL.length - 0.6;
  const lowest = outside ? HALL.height + 0.6 : getFloorHeightAt(x, z) + 0.5;
  const y = THREE.MathUtils.clamp(cur.y, lowest, Math.max(30, HALL.length * 0.8));
  if (y !== cur.y) walkVel.y = 0;
  cur.set(x, y, z);
  // Lean gently into sideways movement
  const roll = reduceMotion ? 0 : -right * 0.05;
  flyRoll += (roll - flyRoll) * Math.min(1, dt * 4);
  applyFP();
}
for (const [id, v] of [['flyUpBtn', 1], ['flyDownBtn', -1]]) {
  const b = $(id);
  b.addEventListener('pointerdown', e => { b.setPointerCapture(e.pointerId); flyLift = v; b.classList.add('on'); buzz(6); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => { flyLift = 0; b.classList.remove('on'); });
  b.addEventListener('contextmenu', e => e.preventDefault());
}

function updateWalk(dt) {
  let fwd = 0, right = 0, yawD = 0, pitchD = 0;
  let sprint = fpSprint || keys.ShiftLeft || keys.ShiftRight;
  if (keys.KeyW || keys.ArrowUp) fwd += 1;
  if (keys.KeyS || keys.ArrowDown) fwd -= 1;
  if (keys.KeyD || keys.ArrowRight) right += 1;
  if (keys.KeyA || keys.ArrowLeft) right -= 1;
  fwd -= joyY; right += joyX;
  for (const pad of (navigator.getGamepads ? navigator.getGamepads() : [])) {
    if (!pad) continue;
    const dz = v => (Math.abs(v) > 0.14 ? v : 0);
    right += dz(pad.axes[0] || 0); fwd -= dz(pad.axes[1] || 0);
    yawD -= dz(pad.axes[2] || 0) * 2.2 * dt; pitchD -= dz(pad.axes[3] || 0) * 1.6 * dt;
    if (pad.buttons[7]?.pressed || pad.buttons[0]?.pressed) sprint = true;
  }
  if (flyMode) {
    let lift = flyLift;
    if (keys.KeyE || keys.Space) lift += 1;
    if (keys.KeyQ || keys.KeyC) lift -= 1;
    for (const pad of (navigator.getGamepads ? navigator.getGamepads() : [])) {
      if (pad?.buttons[5]?.pressed) lift += 1;
      if (pad?.buttons[4]?.pressed) lift -= 1;
    }
    if (yawD || pitchD) flyPath = null;
    fpYaw += yawD; fpPitch = THREE.MathUtils.clamp(fpPitch + pitchD, -1.25, 1.25);
    updateFly(dt, fwd, right, THREE.MathUtils.clamp(lift, -1, 1), sprint);
    return;
  }
  if (yawD || pitchD) { fpYaw += yawD; fpPitch = THREE.MathUtils.clamp(fpPitch + pitchD, -1.25, 1.25); applyFP(); }
  // Walking pace (1.6 m/s, a relaxed stroll) or faster (4.5 m/s); eases in and out instead of jerking
  const len = Math.hypot(fwd, right);
  if (len > 1) { fwd /= len; right /= len; }
  const pace = sprint ? 4.5 : 1.6;
  const f = new THREE.Vector3(-Math.sin(fpYaw), 0, -Math.cos(fpYaw));
  const r = new THREE.Vector3(Math.cos(fpYaw), 0, -Math.sin(fpYaw));
  const want = f.multiplyScalar(fwd * pace).addScaledVector(r, right * pace);
  walkVel.lerp(want, Math.min(1, dt * 7));
  if (walkVel.lengthSq() > 1e-5) {
    const cur = camera.position;
    const clampX = v => THREE.MathUtils.clamp(v, -HALL.width / 2 + 0.6, HALL.width / 2 - 0.6);
    const clampZ = v => THREE.MathUtils.clamp(v, 1.0, HALL.length - 0.6);
    let nx = clampX(cur.x + walkVel.x * dt), nz = clampZ(cur.z + walkVel.z * dt);
    const stepUp = (x, z) => getFloorHeightAt(x, z) - getFloorHeightAt(cur.x, cur.z) > 0.65;
    // If you are already standing inside a piece (e.g. after a jump), you may only move out of it
    const inside = blockedAt(cur.x, cur.z);
    const ok = (x, z) => {
      if (stepUp(x, z)) return false;
      const b = blockedAt(x, z);
      if (!b) return true;
      if (b !== inside) return false;
      const c = inside.userData.st;
      return Math.hypot(x - c.x, z - c.z) > Math.hypot(cur.x - c.x, cur.z - c.z);
    };
    if (!ok(nx, nz)) {
      // slide along the table or wall instead of stopping dead
      if (ok(nx, cur.z)) nz = cur.z;
      else if (ok(cur.x, nz)) nx = cur.x;
      else { nx = cur.x; nz = cur.z; walkVel.set(0, 0, 0); }
    }
    cur.x = nx; cur.z = nz;
  }
  const ty = getFloorHeightAt(camera.position.x, camera.position.z) + 1.68;
  camera.position.y += (ty - camera.position.y) * Math.min(1, dt * 10);
}

// =============================================================================
// 8b. PLAN MODE — a top-down floor plan for arranging the layout
// -----------------------------------------------------------------------------
// The camera looks straight down, one finger/left mouse pans, pinch/scroll zooms.
// A 1 m grid (bold every 5 m) and area names are shown; dragged pieces snap to 25 cm.
// =============================================================================
let planMode = false;
const SNAP = 0.25;
const planGroup = new THREE.Group();
planGroup.visible = false;
scene.add(planGroup);
let planLabels = [];

function buildPlanOverlay() {
  planGroup.clear();
  for (const l of planLabels) l.el.remove();
  planLabels = [];
  const W = HALL.width, L = HALL.length, SL = HALL.stageLength, SH = HALL.stageHeight;
  const thin = [], bold = [];
  const lineAt = (arr, x1, y, z1, x2, z2) => arr.push(x1, y, z1, x2, y, z2);
  for (let x = -Math.floor(W / 2); x <= W / 2; x++) {
    const arr = x % 5 === 0 ? bold : thin;
    lineAt(arr, x, 0.03, SL, x, L);
    lineAt(arr, x, SH + 0.03, 0, x, SL);
  }
  for (let z = 0; z <= L; z++) {
    const arr = z % 5 === 0 ? bold : thin;
    const y = z <= SL ? SH + 0.03 : 0.03;
    lineAt(arr, -W / 2, y, z, W / 2, z);
  }
  const mk = (pts, op) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: op, depthWrite: false, toneMapped: false }));
    m.renderOrder = 4; m.raycast = noRaycast;
    planGroup.add(m);
  };
  mk(thin, 0.16); mk(bold, 0.42);
  // Area names (English Garden layout), drawn on the floor plan
  if (hallStyle === 'garden' && placed.length) {
    const P = gardenPlan(HALL);
    const dine = (P.frontZ + P.backZ) / 2 + 1, stand = (P.standFrom + P.standTo) / 2;
    const areas = [
      ['Stage', 0, SL * 0.5], ['Bride & groom', 0, P.coupleZ],
      ['Parents', P.parentX, P.coupleZ - 2.6], ['Parents', -P.parentX, P.coupleZ - 2.6],
      ['Family table', P.side, dine], ['Friends\' table', -P.side, dine],
      ['Food & drinks', P.wall - 1.6, P.food[0] + 1.5], ['Food & drinks', -P.wall + 1.6, P.food[0] + 1.5],
      ['Standing area', 0, stand], ['Snacks', P.wall - 1.4, P.cartZ], ['Snacks', -P.wall + 1.4, P.cartZ],
      ['Photobooth', -P.wall + 1.8, P.boothZ], ['OOTD', -P.wall + 1.2, P.ootdZ], ['Check-in', -3.6, P.checkZ + 1.6],
      ['Photo wall', P.wall - 1.5, P.photoZ], ['Swing', P.wall - 1.2, P.swingZ], ['Guest books', 0, P.bookZ + 1.2]
    ];
    for (const [name, x, z] of areas) {
      if (z > L || Math.abs(x) > W / 2) continue;
      const el = document.createElement('div');
      el.className = 'plan-label';
      el.textContent = name;
      labelsLayer.appendChild(el);
      planLabels.push({ el, pos: new THREE.Vector3(x, getFloorHeightAt(x, z) + 0.05, z) });
    }
  }
}
function updatePlanLabels() {
  for (const it of planLabels) {
    if (!planMode) { it.el.style.display = 'none'; continue; }
    const p = it.pos.clone().project(camera);
    if (p.z > 1) { it.el.style.display = 'none'; continue; }
    it.el.style.display = 'block';
    it.el.style.left = `${(p.x * 0.5 + 0.5) * innerWidth}px`;
    it.el.style.top = `${(-p.y * 0.5 + 0.5) * innerHeight}px`;
  }
}
function planCamera() {
  const W = HALL.width, L = HALL.length;
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  // Phone (portrait): the hall runs up the screen. Wide screen: it runs across.
  if (camera.aspect < 1) {
    const h = Math.max(L / 2 / tanV, W / 2 / (tanV * camera.aspect)) * 1.08;
    return { pos: [0, h, L / 2 + 0.01], target: [0, 0, L / 2] };
  }
  const h = Math.max(L / 2 / (tanV * camera.aspect), W / 2 / tanV) * 1.1;
  return { pos: [0.01, h, L / 2], target: [0, 0, L / 2] };
}
function setPlanMode(on) {
  if (on && walkMode) setWalkMode(false);
  stopTour();
  planMode = on;
  $('planBtn').classList.toggle('on', on);
  $('planLbl').textContent = on ? 'Exit plan' : 'Plan';
  document.body.classList.toggle('plan-mode', on);
  applyControls();
  if (on) {
    buildPlanOverlay();
    planGroup.visible = true;
    const p = planCamera();
    animState = { sp: camera.position.clone(), ep: new THREE.Vector3(...p.pos), st: controls.target.clone(), et: new THREE.Vector3(...p.target), t: reduceMotion ? 0.999 : 0 };
    toggleState.cutaway = true; applyToggles(); syncToggleChips();
    toast(editMode ? 'Plan view: tap a piece, then drag it' : 'Plan view: tap Edit to move pieces');
  } else {
    planGroup.visible = false;
    updatePlanLabels();
    flyTo('overview');
  }
  if (selected) updateSelectionVisual();
}

// =============================================================================
// 9. CAMERA VIEWS & TOUR
// =============================================================================
let animState = null, touring = false;
function preset(name) {
  const W = HALL.width, L = HALL.length, SL = HALL.stageLength, SH = HALL.stageHeight;
  return {
    aisle: { pos: [0, 1.65, Math.min(L - 4, SL + 19)], target: [0, SH + 1.4, SL * 0.55], cut: false },
    stage: { pos: [0, 1.7, SL + 7.5], target: [0, SH + 1.5, SL * 0.35], cut: false },
    sideStairs: { pos: [-W / 2 + 4.8, SH + 1.6, SL + 7.2], target: [-W / 2 + 1.3, SH * 0.8, SL + 0.8], cut: false },
    overview: camera.aspect < 1
      ? { pos: [W * 0.7, Math.max(40, L * 0.62), L * 1.02], target: [0, 0, L * 0.42], cut: true }   // phone (portrait)
      : { pos: [W * 1.8, Math.max(30, L * 0.36), L * 0.72], target: [0, 1.2, L * 0.46], cut: true },
    topDown: { pos: [0, Math.max(45, L * 0.96), L * 0.52], target: [0, 0, L * 0.5], cut: true },
    entrance: { pos: [0, 1.7, L - 4], target: [0, SH + 1.2, SL], cut: false },
    // English garden event areas (match the layout in events.js)
    ...gardenViews()
  }[name];
}
function gardenViews() {
  // Quick views for each zone of the English Garden layout (positions come from events.js)
  const P = gardenPlan(HALL);
  const { L, half, wall, side } = P;
  const v = (pos, target) => ({ pos, target, cut: false });
  return {
    ...(hallStyle === 'garden' ? {       // stand between two arches, not inside one; the flowers overhead end at 2.5 m
      aisle: v([0, 1.65, P.arches[2] - 0.5], [0, 1.6, HALL.stageLength * 0.55]),     // level, at eye height, under the hanging flowers
      entrance: v([0, 1.7, L - 1.5], [0, HALL.stageHeight + 0.9, HALL.stageLength])
    } : {}),
    coupleView: v([0, 1.45, P.coupleZ - 0.75], [0, 0.9, P.coupleZ + 12]),                 // what the couple sees
    couple: v([0, 1.75, P.coupleZ + 6], [0, 1.5, P.coupleZ - 1.5]),
    parents: v([P.parentX - 3.1, 1.9, P.coupleZ + 3.6], [P.parentX, 0.75, P.coupleZ]),
    family: v([side - 1.8, 1.9, P.dineEnd + 1.5], [side, 0.9, P.frontZ]),
    friends: v([-side + 1.8, 1.9, P.dineEnd + 1.5], [-side, 0.9, P.frontZ]),
    food: v([wall - 1.9, 1.7, P.drinks[0] + 4.4], [wall - 1, 0.95, P.food[0] - 1]),
    mingle: v([0, 1.7, P.standTo + 3.2], [2.2, 1.2, P.standFrom - 3]),
    booth: v([-2.2, 1.65, P.boothZ - 1.2], [-wall + 1, 1.4, P.boothZ + 0.2]),
    guestBooks: v([-3.35, 1.5, P.bookZ + 1.35], [-3.4, 0.85, P.bookZ]),
    phone: v([4.3, 1.5, P.phoneZ + 1.35], [4.3, 0.85, P.phoneZ]),
    photo: v([1.6, 1.7, P.photoZ - 2.0], [wall - 0.5, 1.4, P.photoZ + 0.1])
  };
}
// ---- Fly-through: a smooth camera flight through each area, at a little above head height ----
let tourPath = null;
function tourStops() {
  const W = HALL.width, L = HALL.length, SL = HALL.stageLength, SH = HALL.stageHeight, H = HALL.height;
  if (hallStyle === 'garden' && placed.length) {
    const P = gardenPlan(HALL);
    const { half, wall, side } = P;
    return [
      ['Welcome', [0, 2.2, L - 1.4], [0, 1.6, L - 14]],
      ['Standing area', [0, 1.9, P.standTo + 1], [0, 1.2, P.standFrom - 8]],
      ['Family table', [half - 0.6, 1.6, P.backZ + 2], [side, 0.9, P.frontZ + 2]],
      ['Food & drinks', [side + 1.5, 1.7, P.gapZ], [wall - 0.8, 1.0, P.food[0]]],
      ['Bride & groom', [0.8, 2.0, P.coupleZ + 4.6], [0, 1.1, P.coupleZ]],
      ['Stage', [2.2, 3.0, P.coupleZ + 0.5], [0, SH + 1.5, SL * 0.3]],
      ['Friends’ table', [-side + 1.4, 2.8, P.frontZ - 2.5], [-side, 0.9, P.backZ]],
      ['Sweet treats', [-2.2, 2.1, P.standFrom + 0.5], [-wall + 0.9, 1.2, P.cartZ]],
      ['Photobooth', [-2.4, 2.0, P.boothZ - 1.4], [-wall + 1, 1.4, P.boothZ]],
      ['Photo wall & swing', [1.4, 2.0, P.phoneZ + 1], [wall - 0.5, 1.4, P.photoZ + 1.5]],
      ['The whole hall', [0, H - 0.8, L - 1.5], [0, 0.6, L * 0.4]]
    ];
  }
  return [
    ['Entrance', [0, 2.0, L - 2], [0, SH + 1.2, SL]],
    ['Aisle', [0, 1.9, SL + 14], [0, SH + 1.4, SL * 0.5]],
    ['Stage', [0, 2.2, SL + 5], [0, SH + 1.6, SL * 0.3]],
    ['Side stairs', [-W / 2 + 4.8, SH + 1.6, SL + 7.2], [-W / 2 + 1.3, SH * 0.8, SL + 0.8]],
    ['Down the hall', [W / 2 - 2, 2.6, SL + 6], [0, 1.2, L - 6]],
    ['The whole hall', [W * 0.3, HALL.height - 0.7, L - 1.5], [0, 0.6, L * 0.42]]
  ];
}
function startTour() {
  const stops = tourStops();
  const P = stops.map(s => new THREE.Vector3(...s[1]));
  const T = stops.map(s => new THREE.Vector3(...s[2]));
  // start from where the camera is, so the flight begins smoothly
  P.unshift(camera.position.clone()); T.unshift(controls.target.clone());
  const names = ['', ...stops.map(s => s[0])];
  const pos = new THREE.CatmullRomCurve3(P, false, 'centripetal');
  const tgt = new THREE.CatmullRomCurve3(T, false, 'centripetal');
  // time for each leg: by distance at ~2.2 m/s, never rushed, plus a pause to look at each stop
  const legs = [];
  for (let i = 1; i < P.length; i++) legs.push(Math.max(3.2, P[i].distanceTo(P[i - 1]) / 2.2));
  tourPath = { pos, tgt, names, legs, leg: 0, t: 0, hold: 0, n: P.length, shown: -1 };
  toggleState.cutaway = false; applyToggles(); syncToggleChips();
}
function stepTour(dt) {
  const tp = tourPath;
  if (!tp) return;
  if (tp.hold > 0) { tp.hold -= dt; return; }
  tp.t += dt / tp.legs[tp.leg];
  if (tp.t >= 1) {
    tp.t = 0; tp.leg++;
    if (tp.leg >= tp.legs.length) { stopTour(); toast('Tour finished · tap Tour to fly again'); return; }
    tp.hold = 1.4;                                   // pause at each stop
  }
  const k = tp.t < 0.5 ? 2 * tp.t * tp.t : 1 - Math.pow(-2 * tp.t + 2, 2) / 2;   // ease in and out
  const u = (tp.leg + k) / (tp.n - 1);
  camera.position.copy(tp.pos.getPoint(u));
  controls.target.copy(tp.tgt.getPoint(u));
  if (tp.shown !== tp.leg) {            // name the place we are flying to
    tp.shown = tp.leg;
    showTourCaption(tp.names[tp.leg + 1]);
  }
}
function showTourCaption(text) {
  const el = $('tourCaption');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(showTourCaption.timer);
  showTourCaption.timer = setTimeout(() => el.classList.remove('show'), 2600);
}
function stopTour() {
  tourPath = null;
  $('tourCaption')?.classList.remove('show');
  if (!touring) return;
  touring = false;
  $('tourBtn').classList.remove('on');
  $('tourLbl').textContent = 'Tour';
  $('tourIcon').innerHTML = '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l6-3.5z"/>';
}
function flyTo(name) {
  if (walkMode) setWalkMode(false);
  if (planMode && name !== 'overview') { planMode = false; setPlanMode(false); }
  stopTour();
  const p = preset(name);
  if (!p) return;
  if (editMode) {                       // while editing, a view moves the map to that area instead
    const far = p.cut;
    editCamera({ x: far ? 0 : p.target[0], z: far ? HALL.length * 0.5 : p.target[2], dist: far ? 44 : 14, turn: 0 });
    return;
  }
  animState = { sp: camera.position.clone(), ep: new THREE.Vector3(...p.pos), st: controls.target.clone(), et: new THREE.Vector3(...p.target), t: reduceMotion ? 0.999 : 0 };
  toggleState.cutaway = p.cut;
  applyToggles();
  syncToggleChips();
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === name));
}
controls.addEventListener('start', () => { stopTour(); animState = null; });

// Standing inside the hall, a drag turns you around on the spot (a small circle just ahead)
// instead of swinging the camera out through the walls. Zooming out is still free.
let stayInside = false;
const touching = new Set();
container.addEventListener('pointerdown', e => {
  touching.add(e.pointerId);
  const c = camera.position;
  const inside = Math.abs(c.x) < HALL.width / 2 && c.z > 0 && c.z < HALL.length && c.y < HALL.height;
  stayInside = inside && touching.size === 1 && !walkMode && !planMode && !editMode;
  if (stayInside) {
    const ahead = controls.target.clone().sub(c);
    if (ahead.length() > 3) controls.target.copy(c).add(ahead.setLength(3));
  }
}, { capture: true });
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => touching.delete(e.pointerId));
container.addEventListener('wheel', () => { stayInside = false; }, { capture: true, passive: true });
function keepCameraInside() {
  if (!stayInside || animState || touring) return;
  const c = camera.position, before = c.clone();
  c.x = THREE.MathUtils.clamp(c.x, -HALL.width / 2 + 0.7, HALL.width / 2 - 0.7);
  c.z = THREE.MathUtils.clamp(c.z, 0.7, HALL.length - 0.7);
  c.y = THREE.MathUtils.clamp(c.y, getFloorHeightAt(c.x, c.z) + 0.6, HALL.height - 0.4);
  controls.target.add(c.clone().sub(before));      // slide along the wall, keep looking the same way
}

// =============================================================================
// 10. DECORATE — placing, moving and editing pieces
// =============================================================================
const placedRoot = new THREE.Group();
scene.add(placedRoot);
const placed = [];
let uidSeq = 1;
let selected = null;

// Soft contact shadow under every piece (makes objects feel grounded)
const blobTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.55, 'rgba(0,0,0,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const blobMat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
const blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const noRaycast = () => {};

// Gold selection ring
const ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 72).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf0cf86, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
ring.renderOrder = 5;
ring.visible = false;
ring.raycast = noRaycast;
scene.add(ring);

const placeholderMat = new THREE.MeshPhysicalMaterial({ color: 0xe8cf98, transparent: true, opacity: 0.35, roughness: 0.4 });

function clampToHall(st) {
  st.x = THREE.MathUtils.clamp(st.x, -HALL.width / 2 + 0.3, HALL.width / 2 - 0.3);
  st.z = THREE.MathUtils.clamp(st.z, 0.45, HALL.length - 0.45);
}

function applyState(w) {
  markShadows();
  const st = w.userData.st;
  w.position.set(st.x, st.y, st.z);
  w.rotation.y = st.r;
  w.scale.setScalar(st.s);
  w.visible = !(editMode && isOverhead(w.userData.def) && !showHanging);   // hanging pieces would cover the tables from above
  w.updateMatrix();
}

// Choose how detailed each piece's flowers are, by distance (checked a few times a second)
let lastDetailAt = 0;
const _eye = new THREE.Vector3(), _near = new THREE.Vector3();
function updateDetail(now) {
  if (now - lastDetailAt < 180) return;
  lastDetailAt = now;
  const steps = isLite() ? [0, 3, 10] : [5, 13, 32];
  camera.getWorldPosition(_eye);
  for (const w of placed) {
    const { st, flowers, flames } = w.userData;
    if (!flowers?.length && !flames.length) continue;
    const box = localBoxOf(w);         // distance to the piece itself, not its middle (arches are wide but thin)
    if (!box) continue;
    const d = box.distanceToPoint(_near.copy(_eye).applyMatrix4(_inv.copy(w.matrixWorld).invert())) * st.s;
    const near = !isLite() ? steps[1] : ['flowerGate', 'flowerRoof'].includes(w.userData.def.id) ? 4.5 : 6;      // the big arches switch sooner: there are many
    const level = d < steps[0] ? 0 : d < near ? 1 : d < steps[2] ? 2 : 3;
    const was = w.userData.detail;
    if (level === was || (was >= 0 && Math.abs(d - [steps[0], near, steps[2]][Math.min(level, was)]) < 0.6)) continue;   // no flicker at the border
    w.userData.detail = level;
    setDetail(flowers, level);
    for (const f of flames) f.visible = level < 3;
  }
}

// Only the pieces a ray could touch (testing every petal in the hall is slow)
const _ball = new THREE.Sphere();
function piecesNearRay(ray, list) {
  return list.filter(w => {
    const b = localBoxOf(w);
    if (!b) return false;
    b.getBoundingSphere(_ball).applyMatrix4(w.matrixWorld);
    return ray.intersectsSphere(_ball);
  });
}

// Find the surface a piece rests on: floor/stage/stairs, or the top of another piece (cake on a table!)
const downRay = new THREE.Raycaster();
function supportY(x, z, self) {
  const base = getFloorHeightAt(x, z);
  downRay.set(new THREE.Vector3(x, base + 2.2, z), new THREE.Vector3(0, -1, 0));
  downRay.far = 2.4;
  const targets = placed.filter(p => p !== self && !p.userData.def.hang && !p.userData.def.noStack && p.userData.content);
  let best = base;
  for (const hit of downRay.intersectObjects(piecesNearRay(downRay.ray, targets), true)) {
    if (!hit.face) continue;
    const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    if (n.y > 0.65 && hit.point.y <= base + 1.5 && hit.point.y > best) best = hit.point.y;
  }
  return best;
}

function settleY(w) {
  const { def, st, size } = w.userData;
  if (def.hang) st.y = HALL.height - size.y * st.s - 0.02;
  else st.y = supportY(st.x, st.z, w);
}

function spawn(def, st) {
  const w = new THREE.Group();
  st.uid = st.uid || uidSeq++;
  uidSeq = Math.max(uidSeq, st.uid + 1);
  if (st.t == null && def.tint) st.t = def.tint;
  w.userData = { def, st, lite: isLite(), size: new THREE.Vector3(0.6, def.h, 0.6), content: null, flames: [], beams: [] };
  const ph = new THREE.Mesh(new THREE.BoxGeometry(0.6, Math.max(0.05, Math.min(def.h, 2.5)), 0.6), placeholderMat);
  ph.position.y = Math.min(def.h, 2.5) / 2;
  w.add(ph);
  w.userData.placeholder = ph;
  w.matrixAutoUpdate = false;
  placedRoot.add(w);
  placed.push(w);
  if (def.hang) st.y = HALL.height - def.h * st.s - 0.02;
  applyState(w);
  w.userData.ready = createContent(def, st.t, isLite()).then(content => {
    if (!w.parent) return;
    w.remove(ph);
    w.add(content);
    w.userData.content = content;
    w.userData.flowers = [];
    w.userData.detail = -1;
    content.traverse(simplifyMaterial);
    freeze(content);
    content.traverse(o => {
      if (o.userData.lod) w.userData.flowers.push(o);
      if (o.userData.flame) w.userData.flames.push(o);
      if (o.userData.beam) { w.userData.beams.push(o); o.raycast = noRaycast; }
    });
    const box = new THREE.Box3().setFromObject(content);
    w.userData.size = box.getSize(new THREE.Vector3());
    if (!def.hang && !def.flat && !def.walkThrough) {   // (an arch only touches the floor at its feet)
      const blob = new THREE.Mesh(blobGeo, blobMat);
      const lb = localBoxOf(w), ls = lb.getSize(new THREE.Vector3()), lc = lb.getCenter(new THREE.Vector3());   // the piece's own footprint, before turning
      blob.scale.set(ls.x * 1.25 + 0.15, 1, ls.z * 1.25 + 0.15);
      blob.position.set(lc.x, 0.004, lc.z);
      blob.raycast = noRaycast;
      blob.renderOrder = -1;
      w.add(blob);
      freeze(blob);
    }
    if (def.hang) { settleY(w); applyState(w); }
    markShadows();
    if (selected === w) updateSelectionVisual();
    assignLights(true);
  }).catch(() => {
    removePiece(w);
    toast(`Couldn't load “${def.name}”. Check your internet, then try again.`);
  });
  return w;
}

function removePiece(w) {
  markShadows();
  const i = placed.indexOf(w);
  if (i >= 0) placed.splice(i, 1);
  w.removeFromParent();
  if (selected === w) deselect();
}

function snapshotItems() {
  return placed.map(w => {
    const s = w.userData.st;
    const o = { id: w.userData.def.id, x: +s.x.toFixed(3), y: +s.y.toFixed(3), z: +s.z.toFixed(3), r: +s.r.toFixed(4), s: +s.s.toFixed(3) };
    if (s.t) o.t = s.t;
    return o;
  });
}

function loadItems(items) {
  for (const w of [...placed]) removePiece(w);
  for (const it of items || []) {
    const def = CATALOG_BY_ID[it.id];
    if (!def) continue;
    spawn(def, { x: it.x, y: it.y || 0, z: it.z, r: it.r || 0, s: it.s || 1, t: it.t });
  }
}

// Put back a whole saved design: hall size, colours, style and pieces
function restoreDesign(d) {
  Object.assign(HALL, d.hall);
  Object.assign(toggleState, d.toggles);
  hallStyle = d.style === 'garden' ? 'garden' : 'classic';
  carpetColour = d.carpet; carpetMat.color.set(carpetColour);
  curtainColour = d.curtain;
  for (const w of [...placed]) removePiece(w);
  renderDims(); rebuildHall();
  setLightingMood(d.mood, true);
  renderHallColours(); renderStyleSeg(); syncToggleChips();
  loadItems(d.items);
}

// ---- Undo history ----
const undoStack = [];
// `whole` also remembers the hall size, colours and style (used when a ready-made event replaces everything)
function pushHistory(whole = false) {
  undoStack.push(JSON.stringify(whole ? buildSave() : snapshotItems()));
  if (undoStack.length > 40) undoStack.shift();
  $('undoBtn').disabled = false;
}
function undo() {
  if (!undoStack.length) { toast('Nothing to undo'); return; }
  deselect();
  const back = JSON.parse(undoStack.pop());
  if (Array.isArray(back)) loadItems(back); else restoreDesign(back);
  $('undoBtn').disabled = !undoStack.length;
  scheduleSave();
  buzz();
  toast('Undone');
}

// ---- Adding ----
function freeSpotNear(x, z) {
  const offsets = [[0, 0], [0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9], [0.9, 0.9], [-0.9, 0.9], [0.9, -0.9], [-0.9, -0.9], [1.8, 0], [-1.8, 0]];
  for (const [dx, dz] of offsets) {
    const nx = x + dx, nz = z + dz;
    if (!placed.some(p => Math.hypot(p.userData.st.x - nx, p.userData.st.z - nz) < 0.7)) return [nx, nz];
  }
  return [x, z];
}

function addPiece(def) {
  let x, z;
  if (walkMode) {
    x = camera.position.x - Math.sin(fpYaw) * 2.5;
    z = camera.position.z - Math.cos(fpYaw) * 2.5;
  } else {
    // Drop it on the floor (or stage) right in the middle of what you are looking at
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(0, -0.05), camera);
    const surfaces = [structureGroup, weddingDecorGroup, centerStairsGroup, sideStairsGroup].filter(g => g?.visible);
    const hit = rc.intersectObjects(surfaces, true).find(h => h.face && h.face.normal.clone().transformDirection(h.object.matrixWorld).y > 0.7 && h.distance < 60);
    if (hit) { x = hit.point.x; z = hit.point.z; }
    else { x = controls.target.x; z = controls.target.z; }
  }
  [x, z] = freeSpotNear(x, z);
  pushHistory();
  const st = { x, y: 0, z, r: 0, s: 1 };
  clampToHall(st);
  // face the guests: pieces on the stage look toward the entrance, others toward the camera
  st.r = Math.atan2(camera.position.x - st.x, camera.position.z - st.z);
  st.r = Math.round(st.r / (Math.PI / 4)) * (Math.PI / 4);
  if (isOverhead(def)) setHanging(true);
  setEditMode(true, { x: st.x, z: st.z });
  const w = spawn(def, st);
  settleY(w); applyState(w);
  w.userData.ready.then(() => { if (!def.hang) { settleY(w); applyState(w); } if (selected === w) updateSelectionVisual(); scheduleSave(); });
  select(w);
  markTried(def.id);
  scheduleSave();
  buzz(12);
  toast(`${def.name} added`);
}

// ---- Edit mode: pieces are locked while viewing, so nothing moves by accident ----
// The hall is then seen from above like a map: slide to move, pinch to zoom, twist to turn.
let editMode = false, editHintShown = false, editTipShown = false;
let beforeEdit = null;                  // where the camera was, so Done brings you back
let showHanging = false;
const LOOK = controls.maxPolarAngle, EDIT_TILT = 0.75, EDIT_MAX_TILT = 1.2;

// What fingers and mouse buttons do in each mode
function applyControls() {
  const map = planMode || editMode, free = !planMode;
  controls.mouseButtons.LEFT = map ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
  controls.mouseButtons.RIGHT = map && free ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
  controls.touches.ONE = map ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  controls.touches.TWO = map && free ? THREE.TOUCH.DOLLY_ROTATE : THREE.TOUCH.DOLLY_PAN;
  controls.enableRotate = free;
  controls.screenSpacePanning = !(editMode && free);      // slide along the floor, not up the screen
  controls.minDistance = editMode ? 3 : 1.2;
  controls.maxDistance = editMode && free ? 60 : 200;
  controls.maxPolarAngle = LOOK;
}
function setEditMode(on, { x, z, back = false } = {}) {
  if (on === editMode) return;
  if (on && walkMode) setWalkMode(false);
  if (on) { if (touring) $('tourBtn').click(); closeSheet(); $('coach').hidden = true; }
  editMode = on;
  document.body.classList.toggle('edit-mode', on);
  for (const w of placed) if (isOverhead(w.userData.def)) applyState(w);
  applyControls();
  if (on) {
    beforeEdit = planMode ? null : { pos: camera.position.clone(), target: controls.target.clone(), cut: toggleState.cutaway };
    if (!planMode) {
      const at = x == null ? floorInView() : { x, z };
      toggleState.cutaway = true; applyToggles(); syncToggleChips();
      const q = Math.PI / 2;            // square to the hall, so tables and walls look straight
      editCamera({ ...at, dist: 14, tilt: EDIT_TILT, turn: Math.round(controls.getAzimuthalAngle() / q) * q });
    }
    if (!editTipShown) { editTipShown = true; toast('Slide to move around, pinch to zoom'); }
  } else {
    drag = null; deselect(); controls.enabled = !walkMode;
    if (beforeEdit && !planMode) {
      toggleState.cutaway = beforeEdit.cut; applyToggles(); syncToggleChips();
      if (back) animState = { sp: camera.position.clone(), ep: beforeEdit.pos, st: controls.target.clone(), et: beforeEdit.target, t: reduceMotion ? 0.999 : 0 };
      else { animState = null; camera.position.copy(beforeEdit.pos); controls.target.copy(beforeEdit.target); camera.lookAt(controls.target); }
    }
    beforeEdit = null;
  }
  if (planMode) updatePlanLabels();
}
// Where a point on the screen (−1 … 1) meets the floor, or null
const _floorRay = new THREE.Raycaster(), _floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function floorAt(nx, ny, y = 0) {
  _floorRay.setFromCamera(new THREE.Vector2(nx, ny), camera);
  _floorPlane.constant = -y;
  return _floorRay.ray.intersectPlane(_floorPlane, new THREE.Vector3());
}
// The spot you are looking at, no more than a few steps ahead
function floorInView() {
  const c = camera.position, dir = camera.getWorldDirection(new THREE.Vector3());
  const hit = floorAt(0, -0.2);
  const p = hit && hit.distanceTo(c) < 14 ? hit : c.clone().addScaledVector(dir.setY(0).normalize(), 8);
  return { x: THREE.MathUtils.clamp(p.x, -HALL.width / 2 + 2, HALL.width / 2 - 2), z: THREE.MathUtils.clamp(p.z, 3, HALL.length - 3) };
}
// Glide the map camera: any of position, distance, turn (radians) and tilt (0 = straight down)
function editCamera({ x, z, dist, turn, tilt } = {}) {
  const from = animState ? { p: animState.ep, t: animState.et } : { p: camera.position, t: controls.target };
  const sph = new THREE.Spherical().setFromVector3(from.p.clone().sub(from.t));
  const tx = x ?? from.t.x, tz = z ?? from.t.z;
  const target = new THREE.Vector3(tx, getFloorHeightAt(tx, tz), tz);
  sph.radius = THREE.MathUtils.clamp(dist ?? sph.radius, 3.5, 55);
  if (turn != null) sph.theta = turn;
  sph.phi = THREE.MathUtils.clamp(tilt ?? sph.phi, 0.03, EDIT_MAX_TILT);
  animState = { sp: camera.position.clone(), ep: target.clone().add(new THREE.Vector3().setFromSpherical(sph)), st: controls.target.clone(), et: target, t: reduceMotion ? 0.999 : 0 };
  wake();
}
// Each frame while editing: stay over the hall, and never tip down to eye level
function keepEditCamera(dt) {
  if (!editMode || walkMode) return;
  if (drag?.moved) edgeScroll(dt);
  if (animState || planMode) return;
  controls.maxPolarAngle = Math.max(EDIT_MAX_TILT, Math.min(LOOK, controls.getPolarAngle()) - 0.03);
  const t = controls.target, was = t.clone();
  t.x = THREE.MathUtils.clamp(t.x, -HALL.width / 2 - 1, HALL.width / 2 + 1);
  t.z = THREE.MathUtils.clamp(t.z, -1, HALL.length + 4);
  camera.position.add(t.clone().sub(was));
}
// Holding a piece near the edge of the screen slides the hall along
function edgeScroll(dt) {
  const edge = 64, push = (v, lo, hi) => v < lo + edge ? -Math.min(1, (lo + edge - v) / edge) : v > hi - edge ? Math.min(1, (v - hi + edge) / edge) : 0;
  const sx = push(drag.x, 0, innerWidth), sy = push(drag.y, 60, innerHeight - 70);
  if (!sx && !sy) return;
  const speed = camera.position.distanceTo(controls.target) * 0.35 * dt;
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0).setY(0).normalize();
  const ahead = new THREE.Vector3(right.z, 0, -right.x);
  const move = right.multiplyScalar(sx * speed).addScaledVector(ahead, -sy * speed);
  const t = controls.target;
  move.x = THREE.MathUtils.clamp(t.x + move.x, -HALL.width / 2, HALL.width / 2) - t.x;
  move.z = THREE.MathUtils.clamp(t.z + move.z, 0, HALL.length) - t.z;
  t.add(move); camera.position.add(move); camera.updateMatrixWorld();
  dragTo(drag.x, drag.y);
}
// Bring a piece out from behind the panel or the edge of the screen
function bringIntoView(w) {
  if (!editMode || walkMode) return;
  const { st, size, def } = w.userData, y = def.hang ? st.y : st.y + size.y * st.s * 0.3;
  if (animState) { animState.t = 1; camera.position.copy(animState.ep); controls.target.copy(animState.et); animState = null; camera.lookAt(controls.target); camera.updateMatrixWorld(); }
  const p = new THREE.Vector3(st.x, y, st.z).project(camera);
  const px = (p.x + 1) / 2 * innerWidth, py = (1 - p.y) / 2 * innerHeight;
  const top = 130, bottom = innerHeight - $('selbar').offsetHeight - 110;
  if (px > 60 && px < innerWidth - 76 && py > top + 20 && py < bottom - 40) return;
  const at = floorAt(0, 1 - (top + bottom) / innerHeight, y);
  if (!at) return;
  const d = new THREE.Vector3(st.x - at.x, 0, st.z - at.z);
  animState = { sp: camera.position.clone(), ep: camera.position.clone().add(d), st: controls.target.clone(), et: controls.target.clone().add(d), t: reduceMotion ? 0.999 : 0 };
}
function isOverhead(def) { return !!(def.hang || def.overhead); }      // pieces above people's heads
function setHanging(on) {
  showHanging = on;
  $('padHang').classList.toggle('on', on);
  for (const w of placed) if (isOverhead(w.userData.def)) applyState(w);
  if (!on && selected && isOverhead(selected.userData.def)) deselect();
}
const mapDist = () => camera.position.distanceTo(controls.target);
const padActions = {
  padIn: () => editCamera({ dist: mapDist() * 0.65 }),
  padOut: () => editCamera({ dist: mapDist() * 1.5 }),
  padTurn: () => { const q = Math.PI / 4; editCamera({ turn: (Math.round(controls.getAzimuthalAngle() / q) + 1) * q }); },
  padTilt: () => editCamera({ tilt: controls.getPolarAngle() > 0.4 ? 0.03 : EDIT_TILT + 0.2 }),
  padHang: () => { setHanging(!showHanging); toast(showHanging ? 'Hanging flowers and lights shown' : 'Hanging flowers and lights hidden'); }
};
for (const [id, act] of Object.entries(padActions)) $(id).addEventListener('click', () => { buzz(); act(); });

$('editBtn').addEventListener('click', () => { buzz(); setEditMode(true); });
$('editDone').addEventListener('click', () => { buzz(); setEditMode(false, { back: true }); toast('Done. Everything is locked in place'); });
$('editUndo').addEventListener('click', undo);

// ---- Selecting ----
function select(w) {
  selected = w;
  closeSheet();
  const def = w.userData.def;
  $('selName').textContent = def.name;
  $('selThumb').innerHTML = '';
  const img = cardImage(def);
  if (img) $('selThumb').appendChild(img);
  $('colourAct').hidden = !def.tint;
  openTray(tray === 'colour' && !def.tint ? 'turn' : tray);
  renderSelColours();
  $('selbar').classList.add('open');
  $('selbar').setAttribute('aria-hidden', 'false');
  setActiveTab(null);
  updateSelectionVisual();
  bringIntoView(w);
}
function deselect() {
  selected = null;
  $('turnKnob').hidden = true;
  ring.visible = false;
  $('selbar').classList.remove('open');
  $('selbar').setAttribute('aria-hidden', 'true');
}
function describePlace(w) {
  const { st, def } = w.userData;
  const b = localBoxOf(w);
  const sx = b ? (b.max.x - b.min.x) * st.s : 0, sz = b ? (b.max.z - b.min.z) * st.s : 0;
  const side = Math.abs(st.x) < 0.3 ? 'on the centre line' : `${Math.abs(st.x).toFixed(1)} m ${st.x < 0 ? 'left' : 'right'} of centre`;
  const fromStage = st.z <= HALL.stageLength ? 'on the stage' : `${(st.z - HALL.stageLength).toFixed(1)} m from the stage`;
  return `${b ? `${sx.toFixed(1)} × ${sz.toFixed(1)} m · ` : ''}${side} · ${fromStage}${def.hang ? ' · hangs' : ''}`;
}
function updateSelectionVisual() {
  if (!selected) { ring.visible = false; return; }
  $('selHint').textContent = walkMode ? 'Exit walk mode to drag it' : describePlace(selected);
  const { size, st, def } = selected.userData;
  const r = Math.max(size.x, size.z) * st.s * 0.6 + 0.18;
  ring.scale.setScalar(r);
  const floorY = def.hang ? getFloorHeightAt(st.x, st.z) : st.y;
  ring.position.set(st.x, floorY + 0.012, st.z);
  ring.visible = true;
  const deg = Math.round(THREE.MathUtils.euclideanModulo(THREE.MathUtils.radToDeg(st.r), 360)) % 360;
  $('turnRange').value = deg; $('turnOut').textContent = `${deg}°`;
  $('sizeRange').value = Math.round(st.s * 100); $('sizeOut').textContent = `${Math.round(st.s * 100)}%`;
}

// ---- Trays under the buttons: Turn, Move, Size and Colour (one open at a time) ----
let tray = 'turn';
function openTray(name) {
  tray = name;
  document.querySelectorAll('[data-tray]').forEach(t => t.classList.toggle('open', t.dataset.tray === name));
  document.querySelectorAll('.act').forEach(b => b.classList.toggle('on', b.dataset.act === name));
}
// Sticks gently to every 15°, so pieces line up without effort
function easyAngle(r) {
  const q = Math.PI / 12, near = Math.round(r / q) * q;
  return Math.abs(near - r) < 0.07 ? near : r;
}
function turnTo(r) { selected.userData.st.r = r; applyState(selected); updateSelectionVisual(); }
function sizeTo(s) {
  selected.userData.st.s = THREE.MathUtils.clamp(s, 0.4, 3);
  settleY(selected); applyState(selected); updateSelectionVisual();
}
// A slider counts as one change for Undo, however long you slide
function slider(id, apply) {
  let sliding = false;
  $(id).addEventListener('input', e => {
    if (!selected) return;
    if (!sliding) { sliding = true; pushHistory(); }
    apply(+e.target.value); scheduleSave();
  });
  $(id).addEventListener('change', () => { sliding = false; buzz(6); });
}
slider('turnRange', v => turnTo(easyAngle(THREE.MathUtils.degToRad(v))));
slider('sizeRange', v => sizeTo(Math.abs(v - 100) < 6 ? 1 : v / 100));

// Move a piece a little, in the direction you see on screen (kept straight with the hall)
function nudgeSelected(dx, dz, step) {
  const q = Math.PI / 2, a = Math.round(controls.getAzimuthalAngle() / q) * q, c = Math.cos(a), sn = Math.sin(a);
  const st = selected.userData.st;
  st.x += (dx * c + dz * sn) * step; st.z += (dz * c - dx * sn) * step;
  clampToHall(st); settleY(selected); applyState(selected); updateSelectionVisual(); scheduleSave();
}
document.querySelectorAll('[data-nudge]').forEach(b => {
  const [dx, dz] = b.dataset.nudge.split(',').map(Number);
  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; };
  b.addEventListener('pointerdown', e => {
    if (!selected || timer) return;
    b.setPointerCapture(e.pointerId); buzz(6); pushHistory();
    let n = 0;
    const go = () => {                  // a tap moves 10 cm; holding keeps going, a little faster
      if (!selected) return stop();
      nudgeSelected(dx, dz, n < 8 ? 0.1 : 0.2);
      timer = setTimeout(go, n++ ? 70 : 320);
    };
    go();
  });
  b.addEventListener('click', e => { if (e.detail === 0 && selected) { pushHistory(); nudgeSelected(dx, dz, 0.1); } });   // keyboard
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, stop);
});

// ---- Turn handle: a round knob in front of the piece; drag it round to face any way ----
const knob = $('turnKnob');
let knobId = null, knobOff = 0;
function knobAngle(e) {
  const p = floorAt(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2, ring.position.y), { st } = selected.userData;
  return p && Math.atan2(p.x - st.x, p.z - st.z);
}
function placeKnob() {
  if (!selected || !editMode || walkMode || drag?.moved) { knob.hidden = true; return; }
  const { st } = selected.userData, R = ring.scale.x + 0.25, y = ring.position.y;
  const c = new THREE.Vector3(st.x, y, st.z).project(camera);
  const k = new THREE.Vector3(st.x + Math.sin(st.r) * R, y, st.z + Math.cos(st.r) * R).project(camera);
  if (c.z > 1 || k.z > 1) { knob.hidden = true; return; }
  const cx = (c.x + 1) / 2 * innerWidth, cy = (1 - c.y) / 2 * innerHeight;
  let dx = (k.x + 1) / 2 * innerWidth - cx, dy = (1 - k.y) / 2 * innerHeight - cy;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len; dy /= len;
  // never on top of a small piece, and never behind the buttons
  const room = (v, d, lo, hi) => d > 0.001 ? (hi - v) / d : d < -0.001 ? (lo - v) / d : Infinity;
  const far = Math.max(58, Math.min(len, room(cx, dx, 34, innerWidth - 98), room(cy, dy, 160, $('selbar').getBoundingClientRect().top - 30)));
  dx *= far; dy *= far;
  knob.hidden = false;
  knob.style.transform = `translate(${Math.round(cx + dx - 24)}px, ${Math.round(cy + dy - 24)}px)`;
}
knob.addEventListener('pointerdown', e => {
  if (!selected) return;
  knobId = e.pointerId; knob.setPointerCapture(e.pointerId);
  knobOff = selected.userData.st.r - (knobAngle(e) ?? selected.userData.st.r);      // no jump when you grab it
  knob.dataset.deg = $('turnOut').textContent;
  knob.classList.add('on'); pushHistory(); buzz(8);
});
knob.addEventListener('pointermove', e => {
  if (e.pointerId !== knobId || !selected) return;
  const a = knobAngle(e);
  if (a == null) return;
  turnTo(easyAngle(a + knobOff));
  knob.dataset.deg = $('turnOut').textContent;
});
for (const ev of ['pointerup', 'pointercancel']) knob.addEventListener(ev, e => {
  if (e.pointerId !== knobId) return;
  knobId = null; knob.classList.remove('on'); scheduleSave(); buzz(6);
});

// ---- Editing actions ----
function doAction(act) {
  const w = selected;
  if (!w) return;
  const st = w.userData.st;
  buzz();
  if (['turn', 'move', 'size', 'colour'].includes(act)) { openTray(act); return; }
  if (act === 'rotL' || act === 'rotR') {          // to the next 45°
    pushHistory();
    const q = Math.PI / 4, d = act === 'rotL' ? 1 : -1;
    st.r = (d > 0 ? Math.floor(st.r / q + 0.01) + 1 : Math.ceil(st.r / q - 0.01) - 1) * q;
    applyState(w);
  } else if (act === 'bigger' || act === 'smaller') {
    const next = THREE.MathUtils.clamp(st.s * (act === 'bigger' ? 1.1 : 1 / 1.1), 0.4, 3);
    if (Math.abs(next - st.s) < 0.001) { toast(act === 'bigger' ? 'That is as big as it goes' : 'That is as small as it goes'); return; }
    pushHistory();
    sizeTo(next);
  } else if (act === 'copy') {
    pushHistory();
    const [nx, nz] = freeSpotNear(st.x + 1.0, st.z);
    const copy = spawn(w.userData.def, { x: nx, y: st.y, z: nz, r: st.r, s: st.s, t: st.t });
    clampToHall(copy.userData.st);
    copy.userData.ready.then(() => { settleY(copy); applyState(copy); if (selected === copy) updateSelectionVisual(); scheduleSave(); });
    settleY(copy); applyState(copy);
    select(copy);
    toast('Copied');
  } else if (act === 'remove') {
    pushHistory();
    const name = w.userData.def.name;
    removePiece(w);
    toast(`Removed ${name}`, 'Undo', undo);
  }
  updateSelectionVisual();
  scheduleSave();
}
document.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => doAction(b.dataset.act)));
$('selClose').addEventListener('click', () => { deselect(); buzz(); });

function renderSelColours() {
  const box = $('selColours');
  box.innerHTML = '';
  if (!selected?.userData.def.tint) return;
  const cur = (selected.userData.st.t || '').toLowerCase();
  for (const [name, hex] of SWATCHES) {
    const b = document.createElement('button');
    b.className = 'swatch' + (hex.toLowerCase() === cur ? ' on' : '');
    b.setAttribute('aria-label', name);
    b.title = name;
    b.innerHTML = `<i style="background:${hex}"></i>`;
    b.addEventListener('click', () => {
      pushHistory();
      selected.userData.st.t = hex;
      if (selected.userData.content) applyTint(selected.userData.content, hex);
      box.querySelectorAll('.swatch').forEach(s => s.classList.remove('on'));
      b.classList.add('on');
      assignLights(true);
      scheduleSave();
      buzz();
    });
    box.appendChild(b);
  }
}

// ---- Pointer (Edit mode only): tap a piece to select it, then drag it to move it ----
const pointer = new THREE.Vector2();
const pickRay = new THREE.Raycaster();
let drag = null;
let down = null;

function pickPiece(e) {
  const r = renderer.domElement.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  pickRay.setFromCamera(pointer, camera);
  const hits = pickRay.intersectObjects(piecesNearRay(pickRay.ray, placed.filter(p => p.visible)), true);
  for (const h of hits) {
    let o = h.object;
    while (o && o.parent !== placedRoot) o = o.parent;
    if (o) return { w: o, point: h.point };
  }
  return null;
}

container.addEventListener('pointerdown', e => {
  if (e.button > 0) return;
  down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, hit: false };
  if (walkMode || drag || !editMode) return;
  const hit = pickPiece(e);
  down.piece = hit?.w;
  // The chosen piece can be grabbed anywhere inside its gold ring, so small pieces are easy to catch
  if (!selected || (hit?.w !== selected && !nearSelected(e))) return;      // anywhere else slides the hall
  down.hit = true;
  controls.enabled = false;            // keep the camera still while moving a piece
  stopTour(); animState = null;
  const st = selected.userData.st, planeY = hit?.w === selected ? hit.point.y : ring.position.y;
  const r = renderer.domElement.getBoundingClientRect();
  const at = floorAt(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, planeY);
  if (!at) { controls.enabled = true; return; }
  drag = { w: selected, id: e.pointerId, planeY, ox: st.x - at.x, oz: st.z - at.z, x: e.clientX, y: e.clientY, moved: false, before: JSON.stringify(snapshotItems()) };
  buzz(8);
}, { capture: true });
function nearSelected(e) {
  const { st } = selected.userData, y = ring.position.y;
  const p = new THREE.Vector3(st.x, y, st.z).project(camera);
  if (Math.hypot((p.x + 1) / 2 * innerWidth - e.clientX, (1 - p.y) / 2 * innerHeight - e.clientY) < 34) return true;
  const f = floorAt(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2, y);
  return !!f && Math.hypot(f.x - st.x, f.z - st.z) < ring.scale.x;
}

// A second finger while holding a piece: twist to turn it
addEventListener('pointerdown', e => {
  if (!drag || e.pointerId === drag.id || drag.twist || e.pointerType !== 'touch') return;
  drag.twist = { id: e.pointerId, x: e.clientX, y: e.clientY, a: Math.atan2(e.clientY - drag.y, e.clientX - drag.x), r: drag.w.userData.st.r };
});
function twistTo() {
  const t = drag.twist;
  drag.w.userData.st.r = easyAngle(t.r - (Math.atan2(t.y - drag.y, t.x - drag.x) - t.a));
  drag.moved = true;
}
function dragTo(x, y) {
  const r = renderer.domElement.getBoundingClientRect();
  const p = floorAt(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2, drag.planeY);
  if (!p || p.distanceTo(camera.position) > 120) return;
  const st = drag.w.userData.st;
  st.x = p.x + drag.ox; st.z = p.z + drag.oz;
  if (planMode) { st.x = Math.round(st.x / SNAP) * SNAP; st.z = Math.round(st.z / SNAP) * SNAP; }
  clampToHall(st);
  settleY(drag.w);
  applyState(drag.w);
  updateSelectionVisual();
}
addEventListener('pointermove', e => {
  if (!drag) return;
  if (e.pointerId === drag.twist?.id) { drag.twist.x = e.clientX; drag.twist.y = e.clientY; twistTo(); dragTo(drag.x, drag.y); return; }
  if (e.pointerId !== drag.id) return;
  if (!drag.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 5) return;   // a shaky tap is not a drag
  drag.x = e.clientX; drag.y = e.clientY;
  if (drag.twist) twistTo();
  dragTo(drag.x, drag.y);
  if (!drag.moved) drag.moved = true;
  document.body.classList.add('moving-piece');      // panels step aside while you move it
});
function endDrag() {
  controls.enabled = !walkMode;
  document.body.classList.remove('moving-piece');
  drag = null;
}

addEventListener('pointerup', e => {
  if (drag?.twist && e.pointerId === drag.twist.id) { drag.twist = null; return; }
  if (drag && e.pointerId === drag.id) {
    if (!drag.moved && down?.piece && down.piece !== selected) { endDrag(); select(down.piece); buzz(8); down = null; return; }
    if (drag.moved) {
      undoStack.push(drag.before);
      if (undoStack.length > 40) undoStack.shift();
      $('undoBtn').disabled = false;
      scheduleSave();
      buzz(6);
    }
    endDrag();
    return;
  }
  // A quick tap on empty space: finish editing / close panels
  if (down && e.pointerId === down.id && !down.hit && e.target === renderer.domElement) {
    const quick = performance.now() - down.t < 350 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6;
    if (quick && !walkMode) {
      const sheetOpen = $('sheet').classList.contains('open');
      if (editMode && down.piece) { select(down.piece); buzz(8); }
      else if (selected) deselect();
      closeSheet();
      // First tap on a piece while viewing: say how to change it
      if (!editMode && !sheetOpen && !editHintShown && !touring && pickPiece(e)) {
        editHintShown = true;
        toast('Locked while you look around', 'Edit', () => setEditMode(true));
      }
    }
  }
  down = null;
});
addEventListener('pointercancel', () => { if (drag) endDrag(); });

// ---- Lamps: share the light pool with the closest glowing pieces ----
let lightTimer = 0;
function assignLights(force = false) {
  if (!force && performance.now() - lightTimer < 400) return;
  lightTimer = performance.now();
  const mood = MOODS[currentMood] || MOODS.ceremony;
  const glowing = placed.filter(p => p.userData.def.glow && p.userData.content && p.visible)
    .sort((a, b) => a.position.distanceToSquared(camera.position) - b.position.distanceToSquared(camera.position));
  lightPool.forEach((l, i) => {
    const w = glowing[i];
    if (!w) { l.intensity = 0; return; }
    const { def, size, st } = w.userData;
    const yOff = def.hang ? size.y * st.s * 0.35 : def.id === 'uplight' ? 1.2 : size.y * st.s * 0.85;
    l.position.set(st.x, st.y + yOff, st.z);
    l.color.set(def.id === 'uplight' ? (st.t || def.tint) : (def.hang ? 0xffe3b5 : 0xffb366));
    l.distance = def.hang ? 12 : def.id === 'uplight' ? 6 : 5;
    l.intensity = def.glow * (def.hang ? 7 : 4) * mood.lamp * st.s;
  });
}

// ---- Auto-seat guests: fills the hall with banquet tables ----
function seatGuests() {
  const SL = HALL.stageLength, L = HALL.length, W = HALL.width;
  const aisleW = Math.min(HALL.aisleWidth, W * 0.28);
  const spots = [];
  for (let z = SL + HALL.stairDepth + 5; z <= L - 5; z += 3.8) {
    for (let x = aisleW / 2 + 2.6; x <= W / 2 - 1.6; x += 3.6) {
      spots.push([-x, z], [x, z]);
      if (spots.length >= 24) break;
    }
    if (spots.length >= 24) break;
  }
  const free = spots.filter(([x, z]) => !placed.some(p => Math.hypot(p.userData.st.x - x, p.userData.st.z - z) < 1.8));
  if (!free.length) { toast('No free space for more tables'); return; }
  pushHistory();
  const def = CATALOG_BY_ID.banquet;
  for (const [x, z] of free) {
    const w = spawn(def, { x, y: 0, z, r: 0, s: 1 });
    settleY(w); applyState(w);
  }
  markTried('banquet');
  scheduleSave();
  buzz(15);
  toast(`Seated ${free.length * 10} guests at ${free.length} tables`, 'Undo', undo);
  flyTo('overview');
}

// ---- Saving (this device) & sharing ----
let saveTimer = null;
function buildSave() {
  return {
    v: 1,
    hall: { length: HALL.length, width: HALL.width, height: HALL.height, stageLength: HALL.stageLength, stageHeight: HALL.stageHeight },
    toggles: { decor: toggleState.decor, sideStairs: toggleState.sideStairs, centerStairs: toggleState.centerStairs, dimensions: toggleState.dimensions },
    carpet: carpetColour, curtain: curtainColour, mood: currentMood, quality, style: hallStyle, layout: EVENTS[0].layout,
    items: snapshotItems()
  };
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(buildSave()));
      $('savedLine').textContent = `${placed.length} piece${placed.length === 1 ? '' : 's'} in your hall · saved on this device`;
    } catch {
      $('savedLine').textContent = 'Saving is blocked in this browser, so changes will be lost when you close it.';
    }
  }, 350);
}

async function share() {
  const data = buildSave();
  delete data.quality;
  const json = JSON.stringify(data);
  const enc = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const url = `${location.origin}${location.pathname}#d=${enc}`;
  buzz();
  if (navigator.share && coarsePointer) {
    try { await navigator.share({ title: 'My 3D Hall design', url }); return; } catch { /* cancelled */ }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied — anyone with it can see your design');
  } catch {
    window.history.replaceState(null, '', url);
    toast('Copy the address bar to share your design');
  }
}

// ---- Collection & ranks ----
const RANKS = [[0, 'New planner'], [3, 'Planner'], [10, 'Stylist'], [25, 'Designer'], [45, 'Master designer']];
function markTried(id) {
  if (tried.has(id)) return;
  const before = rankFor(tried.size);
  tried.add(id);
  try { localStorage.setItem(TRIED_KEY, JSON.stringify([...tried])); } catch { /* ignore */ }
  const after = rankFor(tried.size);
  if (after[1] !== before[1]) setTimeout(() => toast(`New rank: ${after[1]} ✦`), 1800);
  renderProgress();
  document.querySelector(`.card[data-id="${id}"]`)?.classList.add('tried');
}
function rankFor(n) { let r = RANKS[0]; for (const k of RANKS) if (n >= k[0]) r = k; return r; }
function renderProgress() {
  const n = tried.size, total = CATALOG.length;
  const [, name] = rankFor(n);
  const next = RANKS.find(r => r[0] > n);
  $('rankName').textContent = name;
  $('triedCount').textContent = `${n} / ${total} pieces tried`;
  $('triedBar').style.width = `${Math.round((n / total) * 100)}%`;
  $('rankNext').textContent = next ? `Try ${next[0] - n} more different piece${next[0] - n === 1 ? '' : 's'} to become a ${next[1]}` : 'You have reached the top rank — beautiful work!';
}

// =============================================================================
// 11. INTERFACE
// =============================================================================
// ---- Toast ----
let toastTimer = null;
function toast(text, actionLabel, action) {
  const t = $('toast');
  $('toastText').textContent = text;
  const btn = $('toastAction');
  btn.onclick = null;
  t.classList.toggle('has-action', !!actionLabel);
  if (actionLabel) {
    btn.textContent = actionLabel;
    btn.onclick = () => { t.classList.remove('show'); action(); };
  }
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), actionLabel ? 5000 : 2400);
}

// ---- Confirm dialog ----
function confirmBox(title, text, okLabel) {
  return new Promise(res => {
    $('modalTitle').textContent = title;
    $('modalText').textContent = text;
    $('modalOk').textContent = okLabel;
    $('modal').hidden = false;
    const done = (v) => { $('modal').hidden = true; res(v); };
    $('modalOk').onclick = () => done(true);
    $('modalCancel').onclick = () => done(false);
    $('modal').onclick = (e) => { if (e.target === $('modal')) done(false); };
  });
}

// ---- Sheet & nav ----
const SHEETS = {
  views: ['Views', 'Jump to a favourite spot'],
  decorate: ['Decorate', 'Tap a piece to add it to your hall'],
  hall: ['Hall', 'Size, stairs, carpet and curtains'],
  lighting: ['Lighting', 'Set the mood for your event']
};
let activeTab = null;
function setActiveTab(tab) {
  activeTab = tab;
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
}
function openSheet(tab) {
  if (walkMode) setWalkMode(false);
  deselect();
  setActiveTab(tab);
  $('sheetTitle').textContent = SHEETS[tab][0];
  $('sheetSub').textContent = SHEETS[tab][1];
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('active', p.dataset.pane === tab));
  $('sheet').classList.add('open');
  $('sheet').setAttribute('aria-hidden', 'false');
  if (tab === 'decorate') {
    renderCards();
    if (!localStorage.getItem(COACH_KEY)) $('coach').hidden = false;
  }
}
function closeSheet() {
  $('sheet').classList.remove('open');
  $('sheet').setAttribute('aria-hidden', 'true');
  if (!selected) setActiveTab(null);
}
document.querySelectorAll('.nav-btn').forEach(b => b.addEventListener('click', () => {
  buzz();
  if (activeTab === b.dataset.tab && $('sheet').classList.contains('open')) closeSheet();
  else openSheet(b.dataset.tab);
}));
$('sheetClose').addEventListener('click', () => { closeSheet(); buzz(); });
$('coachOk').addEventListener('click', () => { $('coach').hidden = true; try { localStorage.setItem(COACH_KEY, '1'); } catch { /* ignore */ } });

// Close popups on any outside tap (but not when tapping the 3D view to drag a piece)
document.addEventListener('pointerdown', e => {
  const inside = e.target.closest('.sheet, .nav, .selbar, .modal, .toast, .coach, .topbar');
  if (inside || e.target === renderer.domElement) return;
  closeSheet();
});

// ---- Views & moods ----
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { flyTo(b.dataset.view); buzz(); closeSheet(); }));
document.querySelectorAll('[data-mood]').forEach(b => b.addEventListener('click', () => { setLightingMood(b.dataset.mood); buzz(); }));
document.querySelectorAll('#qualitySeg button').forEach(b => b.addEventListener('click', () => {
  quality = b.dataset.q; applyQuality(); scheduleSave(); buzz();
  toast(quality === 'high' ? 'Best look: soft glow and sharper shadows' : 'Smooth: faster on phones');
}));

// ---- Top buttons ----
$('walkBtn').addEventListener('click', () => { buzz(); setWalkMode(flyMode || !walkMode); });
$('flyBtn').addEventListener('click', () => { buzz(); setFlyMode(!flyMode); });
$('planBtn').addEventListener('click', () => { buzz(); setPlanMode(!planMode); });
$('tourBtn').addEventListener('click', () => {
  buzz();
  if (walkMode) setWalkMode(false);
  if (planMode) setPlanMode(false);
  setEditMode(false); closeSheet();
  touring = !touring;
  animState = null;
  if (touring) startTour();
  $('tourBtn').classList.toggle('on', touring);
  $('tourLbl').textContent = touring ? 'Stop' : 'Tour';
  $('tourIcon').innerHTML = touring ? '<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>' : '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l6-3.5z"/>';
  if (touring) { toggleState.cutaway = false; applyToggles(); syncToggleChips(); }
});
$('shareBtn').addEventListener('click', share);

// ---- Decorate cards ----
let currentCat = 'all';
let searchText = '';
const thumbCache = new Map();

function cardImage(def) {
  const src = thumbUrl(def) || thumbCache.get(def.id);
  if (!src) return null;
  const img = new Image();
  img.alt = '';
  img.decoding = 'async';
  img.loading = 'lazy';
  img.onload = () => img.classList.add('ready');
  img.src = src;
  return img;
}

function renderChips() {
  const box = $('catChips');
  box.innerHTML = '';
  for (const c of CATEGORIES) {
    const b = document.createElement('button');
    b.className = 'chip' + (c.id === currentCat ? ' active' : '');
    b.textContent = c.name;
    b.addEventListener('click', () => { currentCat = c.id; buzz(); renderChips(); renderCards(); });
    box.appendChild(b);
  }
}

function renderCards() {
  const grid = $('cardGrid');
  grid.innerHTML = '';
  const q = searchText.trim().toLowerCase();
  const list = CATALOG.filter(d => (currentCat === 'all' || d.cat === currentCat || d.also === currentCat) && (!q || d.name.toLowerCase().includes(q) || d.cat.includes(q)))
    .sort((a, b) => (a.cat === currentCat ? 0 : 1) - (b.cat === currentCat ? 0 : 1));   // a group's own pieces first
  if (!list.length) {
    grid.innerHTML = '<div class="empty-note">No pieces match that search.</div>';
    return;
  }
  for (const def of list) {
    const card = document.createElement('button');
    card.className = 'card' + (tried.has(def.id) ? ' tried' : '');
    card.dataset.id = def.id;
    card.setAttribute('aria-label', `Add ${def.name}`);
    const imgBox = document.createElement('div');
    imgBox.className = 'card-img';
    const img = cardImage(def);
    if (img) imgBox.appendChild(img);
    else { imgBox.innerHTML = '<span class="shimmer"></span>'; cardWatch.observe(card); }
    card.appendChild(imgBox);
    const name = document.createElement('div');
    name.className = 'card-name';
    name.textContent = def.name;
    card.appendChild(name);
    if (def.kind !== 'craft') card.insertAdjacentHTML('beforeend', '<span class="badge">REAL</span>');
    card.insertAdjacentHTML('beforeend', '<span class="tick">✓</span>');
    card.addEventListener('click', () => addPiece(def));
    grid.appendChild(card);
  }
}
$('searchInput').addEventListener('input', e => { searchText = e.target.value; renderCards(); });

// Thumbnails for pieces made in code: rendered once in a small studio scene
let thumbRenderer = null, thumbScene = null, thumbCam = null;
const thumbQueue = [];
let thumbBusy = false;
// Draw a card's picture only when it scrolls into view
const cardWatch = new IntersectionObserver(list => {
  for (const e of list) if (e.isIntersecting) { cardWatch.unobserve(e.target); queueThumb(CATALOG_BY_ID[e.target.dataset.id]); }
}, { rootMargin: '120px' });
function queueThumb(def) {
  if (thumbCache.has(def.id) || thumbQueue.includes(def)) return;
  thumbQueue.push(def);
  if (!thumbBusy) setTimeout(nextThumb, 60);
}
async function nextThumb() {
  const def = thumbQueue.shift();
  if (!def) { thumbBusy = false; return; }
  thumbBusy = true;
  try {
    if (!thumbRenderer) {
      thumbRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      thumbRenderer.setSize(256, 256);
      thumbRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      thumbScene = new THREE.Scene();
      const pm = new THREE.PMREMGenerator(thumbRenderer);
      thumbScene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture;
      const d = new THREE.DirectionalLight(0xffffff, 1.6);
      d.position.set(3, 5, 4);
      thumbScene.add(d, new THREE.AmbientLight(0xffffff, 0.4));
      thumbCam = new THREE.PerspectiveCamera(28, 1, 0.01, 200);
    }
    const obj = await createContent(def, def.tint, isLite());
    thumbScene.add(obj);
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    const radius = size.length() / 2;
    const dist = radius / Math.sin(THREE.MathUtils.degToRad(thumbCam.fov / 2)) * 0.98;
    const dir = def.flat ? new THREE.Vector3(0.5, 1.4, 0.9).normalize() : new THREE.Vector3(0.62, 0.42, 1).normalize();
    thumbCam.position.copy(centre).addScaledVector(dir, dist);
    thumbCam.near = dist / 50; thumbCam.far = dist * 4;
    thumbCam.updateProjectionMatrix();
    thumbCam.lookAt(centre);
    thumbRenderer.render(thumbScene, thumbCam);
    const url = thumbRenderer.domElement.toDataURL('image/png');
    thumbScene.remove(obj);
    thumbCache.set(def.id, url);
    const box2 = document.querySelector(`.card[data-id="${def.id}"] .card-img`);
    if (box2) { box2.innerHTML = ''; box2.appendChild(cardImage(def)); }
  } catch { /* leave the placeholder */ }
  setTimeout(nextThumb, 16);
}

$('autoTablesBtn').addEventListener('click', seatGuests);
$('undoBtn').addEventListener('click', undo);
$('clearBtn').addEventListener('click', async () => {
  if (!placed.length) { toast('Your hall has no added pieces yet'); return; }
  const ok = await confirmBox('Clear your design?', `This removes all ${placed.length} pieces you added. You can still undo right after.`, 'Yes, clear');
  if (!ok) return;
  pushHistory();
  deselect();
  for (const w of [...placed]) removePiece(w);
  scheduleSave();
  toast('Design cleared', 'Undo', undo);
});

// ---- Hall panel ----
const DIMS = [
  { key: 'length', label: 'Hall length', fixed: 0 },
  { key: 'width', label: 'Hall width', fixed: 0 },
  { key: 'height', label: 'Ceiling height', fixed: 1 },
  { key: 'stageLength', label: 'Stage depth', fixed: 1 },
  { key: 'stageHeight', label: 'Stage height', fixed: 1 }
];
let rebuildTimer = null;
function queueRebuild() { clearTimeout(rebuildTimer); rebuildTimer = setTimeout(() => { rebuildHall(); scheduleSave(); }, 140); }
function renderDims() {
  const box = $('dimRows');
  box.innerHTML = '';
  for (const d of DIMS) {
    const [min, max, step] = LIMITS[d.key];
    const row = document.createElement('div');
    row.className = 'dim-row';
    row.innerHTML = `<div class="dim-head"><span>${d.label}</span><div class="stepper"><button aria-label="Less">−</button><output></output><button aria-label="More">+</button></div></div><input type="range" min="${min}" max="${max}" step="${step}" aria-label="${d.label}">`;
    const out = row.querySelector('output'), range = row.querySelector('input');
    const show = () => { out.textContent = `${HALL[d.key].toFixed(d.fixed)} m`; range.value = HALL[d.key]; };
    const set = (v) => { HALL[d.key] = +THREE.MathUtils.clamp(Math.round(v / step) * step, min, max).toFixed(2); show(); queueRebuild(); };
    const [minus, plus] = row.querySelectorAll('button');
    minus.addEventListener('click', () => { set(HALL[d.key] - step); buzz(); });
    plus.addEventListener('click', () => { set(HALL[d.key] + step); buzz(); });
    range.addEventListener('input', () => set(parseFloat(range.value)));
    show();
    box.appendChild(row);
  }
}
const TOGGLES = [
  ['decor', 'Wedding stage & decor'], ['sideStairs', 'Side stairs'], ['centerStairs', 'Centre stairs'],
  ['cutaway', 'Roof off'], ['dimensions', 'Measurements']
];
function syncToggleChips() {
  document.querySelectorAll('.tchip').forEach(c => c.classList.toggle('on', !!toggleState[c.dataset.key]));
}
function renderToggles() {
  const box = $('toggleChips');
  box.innerHTML = '';
  for (const [key, label] of TOGGLES) {
    const b = document.createElement('button');
    b.className = 'tchip';
    b.dataset.key = key;
    b.textContent = label;
    b.addEventListener('click', () => {
      toggleState[key] = !toggleState[key];
      applyToggles(); syncToggleChips(); scheduleSave(); buzz();
    });
    box.appendChild(b);
  }
  syncToggleChips();
}
function renderSwatches(boxId, list, current, onPick) {
  const box = $(boxId);
  box.innerHTML = '';
  for (const [name, hex] of list) {
    const b = document.createElement('button');
    b.className = 'swatch' + (hex.toLowerCase() === current().toLowerCase() ? ' on' : '');
    b.title = name;
    b.setAttribute('aria-label', name);
    b.innerHTML = `<i style="background:${hex}"></i>`;
    b.addEventListener('click', () => {
      onPick(hex);
      box.querySelectorAll('.swatch').forEach(s => s.classList.remove('on'));
      b.classList.add('on');
      scheduleSave(); buzz();
      toast(`${name} chosen`);
    });
    box.appendChild(b);
  }
}
function renderHallColours() {
  renderSwatches('carpetSwatches', CARPETS, () => carpetColour, hex => { carpetColour = hex; carpetMat.color.set(hex); });
  renderSwatches('curtainSwatches', CURTAINS, () => curtainColour, hex => { curtainColour = hex; curtainMat?.color.set(hex); });
}

// ---- Hall style (classic gold pelamin / English garden) ----
function renderStyleSeg() {
  $('gardenViews').hidden = hallStyle !== 'garden';
  document.querySelectorAll('#styleSeg button').forEach(b => b.classList.toggle('on', b.dataset.style === hallStyle));
}
function setHallStyle(style) {
  if (style === hallStyle) return;
  hallStyle = style;
  rebuildHall(); renderStyleSeg(); scheduleSave(); buzz();
  toast(style === 'garden' ? 'English garden style: ivory aisle, room for your own arches and flowers' : 'Classic style: gold pelamin and royal umbrellas');
}
document.querySelectorAll('#styleSeg button').forEach(b => b.addEventListener('click', () => setHallStyle(b.dataset.style)));

// ---- Ready-made events: one tap lays out a whole styled event ----
function renderEvents() {
  const box = $('eventList');
  box.innerHTML = '';
  for (const ev of EVENTS) {
    const card = document.createElement('div');
    card.className = 'event-card';
    card.innerHTML = `<div class="event-art" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="event-text"><small>Ready-made event</small><b></b><span></span></div>
      <button class="soft-btn primary">Set it up</button>`;
    card.querySelector('b').textContent = ev.name;
    card.querySelector('span').textContent = ev.blurb;
    card.querySelector('button').addEventListener('click', () => applyEvent(ev));
    box.appendChild(card);
  }
}
async function applyEvent(ev, view = 'overview', { welcome = false } = {}) {
  buzz();
  if (placed.length) {
    const ok = await confirmBox(`Set up the ${ev.name}?`, `This swaps the ${placed.length} pieces in your hall for the full ${ev.name} layout. You can undo right after.`, 'Yes, set it up');
    if (!ok) return;
  }
  if (!welcome) pushHistory(true);
  deselect();
  for (const w of [...placed]) removePiece(w);
  hallStyle = ev.style;
  carpetColour = ev.carpet; carpetMat.color.set(carpetColour);
  curtainColour = ev.curtain;
  toggleState.decor = true;
  if (ev.hall) { Object.assign(HALL, ev.hall); renderDims(); }   // the event's own hall size
  rebuildHall();
  setLightingMood(ev.mood, true);
  renderHallColours(); renderStyleSeg(); syncToggleChips();
  const items = ev.build({ ...HALL, aisleWidth: HALL.aisleWidth });
  for (const it of items) {
    const def = CATALOG_BY_ID[it.id];
    if (!def) continue;
    const st = { x: it.x, y: 0, z: it.z, r: it.r || 0, s: it.s || 1, t: it.t };
    clampToHall(st);
    const w = spawn(def, st);
    settleY(w); applyState(w);
    w.userData.ready.then(() => { if (!def.hang) { settleY(w); applyState(w); } });
  }
  scheduleSave();
  closeSheet();
  flyTo(view);
  if (welcome) toast('Welcome! Take a tour of the hall', 'Tour', () => $('tourBtn').click());
  else toast(`${ev.name} is ready: ${items.length} pieces placed`, 'Undo', undo);
}
function remember(key, value) { try { localStorage.setItem(key, value); } catch { /* storage blocked */ } }

// The plain address opens the current ready-made hall. Visitors keep their own changes to it;
// older designs are replaced once, the first time they come back after the layout changes.
function wantsCurrentLayout() {
  if (isCurrent(S)) return false;
  if (saved.data) remember(BEFORE_KEY, JSON.stringify(saved.data));
  return true;
}

$('resetHallBtn').addEventListener('click', () => {
  Object.assign(HALL, DEFAULT_HALL);
  renderDims(); rebuildHall(); scheduleSave(); buzz();
  if (!walkMode) flyTo('aisle');
  toast(`Hall size reset to ${DEFAULT_HALL.length} × ${DEFAULT_HALL.width} m`);
});

// =============================================================================
// 12. MAIN LOOP & START-UP
// =============================================================================
function updateDimensionLabels() {
  const show = dimensionsGroup?.visible;
  for (const it of dimensionLabels) {
    if (!show) { it.el.style.display = 'none'; continue; }
    const p = it.pos.clone().project(camera);
    if (p.z > 1) { it.el.style.display = 'none'; continue; }
    it.el.style.display = 'block';
    it.el.style.left = `${(p.x * 0.5 + 0.5) * innerWidth}px`;
    it.el.style.top = `${(-p.y * 0.5 + 0.5) * innerHeight}px`;
  }
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  fitLens();
  camera.updateProjectionMatrix();
  setPixelRatio(pixelRatio);
});

const clock = new THREE.Clock();
function animate(now = performance.now()) {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = clock.elapsedTime;
  if (walkMode) {
    updateWalk(dt);
  } else {
    if (touring) {
      stepTour(dt);
    } else if (animState) {
      animState.t = Math.min(1, animState.t + dt * 1.3);
      const k = 1 - Math.pow(1 - animState.t, 3);
      camera.position.lerpVectors(animState.sp, animState.ep, k);
      controls.target.lerpVectors(animState.st, animState.et, k);
      if (animState.t >= 1) animState = null;
    }
    controls.update();
    keepCameraInside();
    keepEditCamera(dt);
  }
  if (selected || touring || animState) wake(300);
  if (!shouldDraw(now)) return;
  lastDrawn = now;
  watchSpeed(now);
  updateDetail(now);
  // Candle flicker (Best look) & selection ring breathing
  if (!reduceMotion) {
    if (!isLite()) for (const w of placed) {
      const f = w.userData.flames;
      for (let i = 0; i < f.length; i++) f[i].scale.y = 2.2 * (1 + 0.1 * Math.sin(t * 13 + i * 2.1 + w.userData.st.uid) + 0.05 * Math.sin(t * 31 + i));
    }
    if (ring.visible) ring.material.opacity = 0.65 + 0.3 * Math.sin(t * 3.2);
  }
  // Looking from above the roof? Hide the ceiling so the hall stays visible
  if (ceilingGroup) ceilingGroup.visible = !toggleState.cutaway && camera.position.y < HALL.height - 0.05;
  assignLights();
  fitKeyShadow();
  updateDimensionLabels();
  updatePlanLabels();
  placeKnob();
  if (quality === 'high') composer.render(); else renderer.render(scene, camera);
}

// Start
const bar = $('loaderBar');
bar.style.width = '35%';
renderChips();
renderProgress();
renderDims();
renderToggles();
renderHallColours();
renderStyleSeg();
renderEvents();
applyQuality();
rebuildHall();
bar.style.width = '70%';
loadBuiltInAssets();
if (S.items?.length && !freshLayout) loadItems(S.items);
$('savedLine').textContent = `${placed.length} piece${placed.length === 1 ? '' : 's'} in your hall · saved on this device`;
if (params.has('stats')) window.hallStats = { renderer, scene, camera, placed };   // for measuring speed: add ?stats
animate();
setTimeout(() => {
  bar.style.width = '100%';
  if (freshLayout) applyEvent(EVENTS[0], 'aisle', { welcome: true });
  setTimeout(() => $('loader').classList.add('hidden'), 350);
  if (saved.shared) toast('Opened a shared design');
}, 60);
