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
  CATALOG, CATALOG_BY_ID, CATEGORIES, SWATCHES, createContent, applyTint, thumbUrl,
  loadPolyHaven, loadGLB, markFontsReady
} from './catalog.js?v=20261215c';
import { EVENTS } from './events.js?v=20261215c';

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
const DEFAULT_HALL = { length: 100, width: 20, height: 8, stageLength: 10, stageHeight: 1.2 };
const LIMITS = {
  length: [25, 150, 1], width: [12, 40, 1], height: [4.5, 14, 0.5], stageLength: [4, 20, 0.5], stageHeight: [0.5, 2.4, 0.1]
};
const clampN = (v, [min, max], fb) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb; };

const CARPETS = [['Royal blue', '#1d4070'], ['Burgundy', '#5c1b27'], ['Emerald', '#1f4b3a'], ['Charcoal', '#2f3034'], ['Champagne', '#b8a283'], ['Ivory', '#d8cfbe'], ['Mist blue', '#8a98a8']];
const CURTAINS = [['Ivory', '#ffffff'], ['Blush', '#f4d2d4'], ['Champagne', '#efdcb6'], ['Sage', '#d2dec6'], ['Dusty blue', '#cfdae8'], ['Lavender', '#ddd3ee'], ['Forest', '#3e5a43']];

function readSaved() {
  // A shared link (#d=...) wins over what is saved on this device
  try {
    const m = location.hash.match(/[#&]d=([^&]+)/);
    if (m) {
      const json = decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))));
      return { data: JSON.parse(json), shared: true };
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
// Tidy the address after a fresh-version reload (see the check in index.html)
if (params.has('fresh')) {
  const clean = new URLSearchParams(location.search);
  clean.delete('fresh');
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
// Hall style: 'classic' (gold Malay pelamin, cream aisle) or 'garden' (English garden: chocolate aisle, no pelamin)
let hallStyle = S.style === 'garden' ? 'garden' : 'classic';
const RUNNER_COLOURS = { classic: 0xe3cda8, garden: 0x4a2e24 };
let quality = S.quality || (coarsePointer ? 'smooth' : 'high');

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
// Lens close to the human eye: ~40° on wide screens (50° would act like a wide-angle lens), 52° on phones
function fitLens() { camera.fov = camera.aspect >= 1 ? 40 : 52; camera.updateProjectionMatrix(); }
fitLens();
camera.position.set(0, 2.25, 29);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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

function applyQuality() {
  const pr = quality === 'high' ? Math.min(devicePixelRatio, 2) : Math.min(devicePixelRatio, 1.25);
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight);
  composer.setPixelRatio(pr);
  composer.setSize(innerWidth, innerHeight);
  keyLight.shadow.mapSize.set(quality === 'high' ? 4096 : 1024, quality === 'high' ? 4096 : 1024);
  keyLight.shadow.map?.dispose(); keyLight.shadow.map = null;
  document.querySelectorAll('#qualitySeg button').forEach(b => b.classList.toggle('on', b.dataset.q === quality));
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

// Fit the sun's shadow box around the area the camera is looking at
function fitKeyShadow() {
  const t = controls.target;
  const reach = THREE.MathUtils.clamp(camera.position.distanceTo(t) * 0.9, 14, 60);
  const sc = keyLight.shadow.camera;
  keyLight.target.position.set(t.x, 0, t.z);
  keyLight.position.set(t.x + 10, 22, t.z + 18);
  sc.left = -reach; sc.right = reach; sc.top = reach; sc.bottom = -reach;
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
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.35, H, L), wallMat);
    w.position.set(side * (W / 2 + 0.175), H / 2, L / 2); w.receiveShadow = true; structure.add(w);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.24, L), baseboardMat);
    base.position.set(side * (W / 2 - 0.04), 0.12, L / 2); structure.add(base);
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, L), panelWallMat);
    crown.position.set(side * (W / 2 - 0.09), H - 0.11, L / 2); structure.add(crown);
  }
  const endGeo = new THREE.BoxGeometry(W + 0.7, H, 0.35);
  const back = new THREE.Mesh(endGeo, wallMat); back.position.set(0, H / 2, -0.175); structure.add(back);
  const front = new THREE.Mesh(endGeo, wallMat); front.position.set(0, H / 2, L + 0.175); structure.add(front);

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

  applyToggles();
  populateBuiltInModels();
  setLightingMood(currentMood, true);
  // Keep placed pieces inside the new walls and hanging pieces at the new ceiling
  for (const w of placed) { clampToHall(w.userData.st); settleY(w); applyState(w); }
  updateSelectionVisual();
}

function applyToggles() {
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
  realModelsGroup.clear();
  const W = HALL.width, L = HALL.length, SL = HALL.stageLength, SH = HALL.stageHeight;
  const pelZ = Math.min(2.5, SL * 0.28);
  const aisleEnd = Math.min(L - 5, SL + HALL.stairDepth + 24);
  const half = HALL.aisleWidth / 2;
  const span = Math.min(W / 2 - 2.6, 7.6);
  const add = (o) => realModelsGroup.add(o);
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
  if (builtIn.pottedPlant) {
    for (const side of [-1, 1]) {
      add(spawnModel(builtIn.pottedPlant, 1.85, new THREE.Vector3(side * (W / 2 - 1.3), SH, 1.5), side));
      add(spawnModel(builtIn.pottedPlant, 1.9, new THREE.Vector3(side * 3.2, 0, L - 1.6), side * 2));
    }
  }
  realModelsGroup.visible = toggleState.decor;
}

function loadBuiltInAssets() {
  const pill = $('assetPill'), text = $('assetText');
  const total = 6;
  let done = 0;
  const step = () => {
    done++;
    text.textContent = done >= total ? 'Real 3D models ready' : `Loading real 3D models ${done}/${total}`;
    if (done >= total) setTimeout(() => pill.classList.add('hidden'), 1200);
  };
  new RGBELoader().load('https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/ballroom_1k.hdr', hdr => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = pmrem.fromEquirectangular(hdr).texture;
    scene.environmentIntensity = 0.55;
    hdr.dispose();
    step();
  }, undefined, step);
  const got = (key) => (root) => { builtIn[key] = root; populateBuiltInModels(); step(); };
  loadGLB(KHRONOS + 'GlamVelvetSofa/glTF-Binary/GlamVelvetSofa.glb', m => {
    if (!m.material || m.material.metalness > 0.5) return;
    m.material = m.material.clone(); m.material.color.setHex(0xefe6d3);
  }).then(got('sofa'), step);
  loadGLB(KHRONOS + 'GlassVaseFlowers/glTF-Binary/GlassVaseFlowers.glb').then(got('vaseFlowers'), step);
  loadPolyHaven('fern_02').then(got('fern'), step);
  loadPolyHaven('shrub_01').then(got('shrub'), step);
  loadPolyHaven('potted_plant_01').then(got('pottedPlant'), step);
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
  stageWarm1.intensity = m.w1;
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
let lookId = null, lastLX = 0, lastLY = 0;

function setWalkMode(on) {
  walkMode = on;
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
    camera.position.set(0, 1.68, Math.min(HALL.length - 4, HALL.stageLength + HALL.stairDepth + 16));
    fpYaw = 0; fpPitch = 0.03;
    applyFP();
    toast('Walk mode — use the circle to move, drag to look');
  } else {
    if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    controls.target.copy(camera.position).addScaledVector(dir, 14);
    controls.update();
  }
}
function applyFP() { camera.quaternion.setFromEuler(new THREE.Euler(fpPitch, fpYaw, 0, 'YXZ')); }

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
let joyId = null;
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
    lastLX = e.clientX; lastLY = e.clientY;
    applyFP();
  }
});
addEventListener('pointerup', e => { if (e.pointerId === lookId) lookId = null; });
$('lockMouseBtn').addEventListener('click', () => renderer.domElement.requestPointerLock?.());
$('sprintBtn').addEventListener('click', () => {
  fpSprint = !fpSprint;
  $('sprintBtn').classList.toggle('on', fpSprint);
  $('sprintBtn').textContent = fpSprint ? 'Walking faster' : 'Walk faster';
  buzz();
});
$('stageStepBtn').addEventListener('click', () => {
  camera.position.set(0, HALL.stageHeight + 1.68, Math.max(4.8, HALL.stageLength - 2.2));
  fpYaw = Math.PI; fpPitch = -0.04; applyFP(); buzz();
});
addEventListener('gamepadconnected', () => { $('walkHint').textContent = 'Controller connected · left stick to walk, right stick to look'; });

const keys = {};
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  keys[e.code] = true;
  if (walkMode) return;
  if (selected && (e.code === 'Delete' || e.code === 'Backspace')) { e.preventDefault(); doAction('remove'); }
  if (selected && e.code === 'KeyR') doAction(e.shiftKey ? 'rotL' : 'rotR');
  if (e.code === 'Escape') { deselect(); closeSheet(); }
  if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') { e.preventDefault(); undo(); }
});
addEventListener('keyup', e => { keys[e.code] = false; });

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
  if (yawD || pitchD) { fpYaw += yawD; fpPitch = THREE.MathUtils.clamp(fpPitch + pitchD, -1.25, 1.25); applyFP(); }
  const speed = (sprint ? 11 : 5) * dt;
  if (Math.abs(fwd) > 0.01 || Math.abs(right) > 0.01) {
    const f = new THREE.Vector3(-Math.sin(fpYaw), 0, -Math.cos(fpYaw));
    const r = new THREE.Vector3(Math.cos(fpYaw), 0, -Math.sin(fpYaw));
    const next = camera.position.clone().addScaledVector(f, fwd * speed).addScaledVector(r, right * speed);
    next.x = THREE.MathUtils.clamp(next.x, -HALL.width / 2 + 0.85, HALL.width / 2 - 0.85);
    next.z = THREE.MathUtils.clamp(next.z, 1.2, HALL.length - 0.85);
    if (getFloorHeightAt(next.x, next.z) - getFloorHeightAt(camera.position.x, camera.position.z) > 0.65) next.z = Math.max(next.z, HALL.stageLength + 0.55);
    camera.position.x = next.x; camera.position.z = next.z;
  }
  const ty = getFloorHeightAt(camera.position.x, camera.position.z) + 1.68;
  camera.position.y += (ty - camera.position.y) * Math.min(1, dt * 10);
}

// =============================================================================
// 9. CAMERA VIEWS & TOUR
// =============================================================================
let animState = null, touring = false, tourTime = 0;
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
  const W = HALL.width, L = HALL.length;
  const half = Math.min(HALL.aisleWidth, W * 0.28) / 2;
  const z0 = HALL.stageLength + HALL.stairDepth;
  const side = half + (W / 2 - half) * 0.52, wall = W / 2;
  return {
    family: { pos: [-wall + 1.1, 1.65, z0 + 0.4], target: [-side + 0.5, 0.85, z0 + 8], cut: false },
    couple: { pos: [side - 6.4, 1.65, z0 + 3.4], target: [side + 0.8, 1.35, z0 + 4.5], cut: false },
    mingle: { pos: [half + 1.3, 1.7, z0 + 7.2], target: [side + 0.6, 1.0, z0 + 17], cut: false },
    photo: { pos: [wall - 7.6, 1.7, z0 + 31.6], target: [wall - 0.5, 1.65, z0 + 31], cut: false },
    lounge: { pos: [side - 3.4, 1.65, z0 + 30.2], target: [side - 0.8, 0.7, z0 + 34], cut: false },
    gateway: { pos: [1.4, 1.65, L - 20], target: [0, 2.3, L - 7], cut: false }
  };
}
function stopTour() {
  if (!touring) return;
  touring = false;
  $('tourBtn').classList.remove('on');
  $('tourLbl').textContent = 'Tour';
  $('tourIcon').innerHTML = '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l6-3.5z"/>';
}
function flyTo(name) {
  if (walkMode) setWalkMode(false);
  stopTour();
  const p = preset(name);
  if (!p) return;
  animState = { sp: camera.position.clone(), ep: new THREE.Vector3(...p.pos), st: controls.target.clone(), et: new THREE.Vector3(...p.target), t: reduceMotion ? 0.999 : 0 };
  toggleState.cutaway = p.cut;
  applyToggles();
  syncToggleChips();
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === name));
}
controls.addEventListener('start', () => { stopTour(); animState = null; });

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
  const st = w.userData.st;
  w.position.set(st.x, st.y, st.z);
  w.rotation.y = st.r;
  w.scale.setScalar(st.s);
}

// Find the surface a piece rests on: floor/stage/stairs, or the top of another piece (cake on a table!)
const downRay = new THREE.Raycaster();
function supportY(x, z, self) {
  const base = getFloorHeightAt(x, z);
  downRay.set(new THREE.Vector3(x, base + 2.2, z), new THREE.Vector3(0, -1, 0));
  downRay.far = 2.4;
  const targets = placed.filter(p => p !== self && !p.userData.def.hang && p.userData.content);
  let best = base;
  for (const hit of downRay.intersectObjects(targets, true)) {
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
  w.userData = { def, st, size: new THREE.Vector3(0.6, def.h, 0.6), content: null, flames: [], beams: [] };
  const ph = new THREE.Mesh(new THREE.BoxGeometry(0.6, Math.max(0.05, Math.min(def.h, 2.5)), 0.6), placeholderMat);
  ph.position.y = Math.min(def.h, 2.5) / 2;
  w.add(ph);
  w.userData.placeholder = ph;
  placedRoot.add(w);
  placed.push(w);
  if (def.hang) st.y = HALL.height - def.h * st.s - 0.02;
  applyState(w);
  w.userData.ready = createContent(def, st.t).then(content => {
    if (!w.parent) return;
    w.remove(ph);
    w.add(content);
    w.userData.content = content;
    content.traverse(o => {
      if (o.userData.flame) w.userData.flames.push(o);
      if (o.userData.beam) { w.userData.beams.push(o); o.raycast = noRaycast; }
    });
    const box = new THREE.Box3().setFromObject(content);
    w.userData.size = box.getSize(new THREE.Vector3());
    if (!def.hang && !def.flat) {
      const blob = new THREE.Mesh(blobGeo, blobMat);
      blob.scale.set(w.userData.size.x * 1.25 + 0.15, 1, w.userData.size.z * 1.25 + 0.15);
      blob.position.y = 0.004;
      blob.raycast = noRaycast;
      blob.renderOrder = -1;
      w.add(blob);
    }
    if (def.hang) { settleY(w); applyState(w); }
    if (selected === w) updateSelectionVisual();
    assignLights(true);
  }).catch(() => {
    removePiece(w);
    toast(`Couldn't load “${def.name}”. Check your internet, then try again.`);
  });
  return w;
}

function removePiece(w) {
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

// ---- Undo history ----
const undoStack = [];
function pushHistory() {
  undoStack.push(JSON.stringify(snapshotItems()));
  if (undoStack.length > 40) undoStack.shift();
  $('undoBtn').disabled = false;
}
function undo() {
  if (!undoStack.length) { toast('Nothing to undo'); return; }
  deselect();
  loadItems(JSON.parse(undoStack.pop()));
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
  const w = spawn(def, st);
  settleY(w); applyState(w);
  w.userData.ready.then(() => { if (!def.hang) { settleY(w); applyState(w); } if (selected === w) updateSelectionVisual(); scheduleSave(); });
  select(w);
  markTried(def.id);
  scheduleSave();
  buzz(12);
  toast(`${def.name} added`);
}

// ---- Selecting ----
function select(w) {
  selected = w;
  closeSheet();
  const def = w.userData.def;
  $('selName').textContent = def.name;
  $('selHint').textContent = walkMode ? 'Exit walk mode to drag it' : (def.hang ? 'Hangs from the ceiling · drag to move' : 'Drag it to move · tap the floor when done');
  $('selThumb').innerHTML = '';
  const img = cardImage(def);
  if (img) $('selThumb').appendChild(img);
  $('colourAct').hidden = !def.tint;
  $('selColours').classList.remove('open');
  $('colourAct').classList.remove('on');
  renderSelColours();
  $('selbar').classList.add('open');
  $('selbar').setAttribute('aria-hidden', 'false');
  setActiveTab(null);
  updateSelectionVisual();
}
function deselect() {
  selected = null;
  ring.visible = false;
  $('selbar').classList.remove('open');
  $('selbar').setAttribute('aria-hidden', 'true');
}
function updateSelectionVisual() {
  if (!selected) { ring.visible = false; return; }
  const { size, st, def } = selected.userData;
  const r = Math.max(size.x, size.z) * st.s * 0.6 + 0.18;
  ring.scale.setScalar(r);
  const floorY = def.hang ? getFloorHeightAt(st.x, st.z) : st.y;
  ring.position.set(st.x, floorY + 0.012, st.z);
  ring.visible = true;
}

// ---- Editing actions ----
function doAction(act) {
  const w = selected;
  if (!w) return;
  const st = w.userData.st;
  buzz();
  if (act === 'rotL' || act === 'rotR') {
    pushHistory();
    st.r += (act === 'rotL' ? 1 : -1) * Math.PI / 12;
    applyState(w);
  } else if (act === 'bigger' || act === 'smaller') {
    const next = THREE.MathUtils.clamp(st.s * (act === 'bigger' ? 1.1 : 1 / 1.1), 0.4, 3);
    if (Math.abs(next - st.s) < 0.001) { toast(act === 'bigger' ? 'That is as big as it goes' : 'That is as small as it goes'); return; }
    pushHistory();
    st.s = next;
    settleY(w); applyState(w);
    toast(`Size ${Math.round(st.s * 100)}%`);
  } else if (act === 'colour') {
    const open = !$('selColours').classList.contains('open');
    $('selColours').classList.toggle('open', open);
    $('colourAct').classList.toggle('on', open);
    return;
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
document.querySelectorAll('.act').forEach(b => b.addEventListener('click', () => doAction(b.dataset.act)));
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

// ---- Pointer: tap to select, drag to move (orbit mode) ----
const pointer = new THREE.Vector2();
const pickRay = new THREE.Raycaster();
let drag = null;
let down = null;

function pickPiece(e) {
  const r = renderer.domElement.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  pickRay.setFromCamera(pointer, camera);
  const hits = pickRay.intersectObjects(placed.filter(p => p.visible), true);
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
  if (walkMode || drag) return;
  const hit = pickPiece(e);
  if (!hit) return;
  down.hit = true;
  controls.enabled = false;            // keep the camera still while moving a piece
  stopTour(); animState = null;
  if (selected !== hit.w) select(hit.w);
  const st = hit.w.userData.st;
  drag = { w: hit.w, id: e.pointerId, planeY: hit.point.y, ox: st.x - hit.point.x, oz: st.z - hit.point.z, moved: false, before: JSON.stringify(snapshotItems()) };
  buzz(8);
}, { capture: true });

addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const r = renderer.domElement.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  pickRay.setFromCamera(pointer, camera);
  const p = new THREE.Vector3();
  if (!pickRay.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -drag.planeY), p)) return;
  if (p.distanceTo(camera.position) > 120) return;
  const st = drag.w.userData.st;
  st.x = p.x + drag.ox; st.z = p.z + drag.oz;
  clampToHall(st);
  settleY(drag.w);
  applyState(drag.w);
  updateSelectionVisual();
  if (!drag.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) {
    drag.moved = true;
    $('selbar').classList.add('dragging');
  }
});

addEventListener('pointerup', e => {
  if (drag && e.pointerId === drag.id) {
    controls.enabled = !walkMode;
    if (drag.moved) {
      undoStack.push(drag.before);
      if (undoStack.length > 40) undoStack.shift();
      $('undoBtn').disabled = false;
      scheduleSave();
      buzz(6);
    }
    $('selbar').classList.remove('dragging');
    drag = null;
    return;
  }
  // A quick tap on empty space: finish editing / close panels
  if (down && e.pointerId === down.id && !down.hit && e.target === renderer.domElement) {
    const quick = performance.now() - down.t < 350 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6;
    if (quick && !walkMode) {
      if (selected) deselect();
      closeSheet();
    }
  }
  down = null;
});
addEventListener('pointercancel', () => { if (drag) { controls.enabled = !walkMode; drag = null; } });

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
    carpet: carpetColour, curtain: curtainColour, mood: currentMood, quality, style: hallStyle,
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
$('walkBtn').addEventListener('click', () => { buzz(); setWalkMode(!walkMode); });
$('tourBtn').addEventListener('click', () => {
  buzz();
  if (walkMode) setWalkMode(false);
  deselect(); closeSheet();
  touring = !touring;
  animState = null;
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
    else { imgBox.innerHTML = '<span class="shimmer"></span>'; queueThumb(def); }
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
    const obj = await createContent(def, def.tint);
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
  toast(style === 'garden' ? 'English garden style: chocolate aisle, room for your own arches and flowers' : 'Classic style: gold pelamin and royal umbrellas');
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
async function applyEvent(ev, view = 'overview') {
  buzz();
  if (placed.length) {
    const ok = await confirmBox(`Set up the ${ev.name}?`, `This swaps the ${placed.length} pieces in your hall for the full ${ev.name} layout. You can undo right after.`, 'Yes, set it up');
    if (!ok) return;
  }
  pushHistory();
  deselect();
  for (const w of [...placed]) removePiece(w);
  hallStyle = ev.style;
  carpetColour = ev.carpet; carpetMat.color.set(carpetColour);
  curtainColour = ev.curtain;
  toggleState.decor = true;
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
  toast(`${ev.name} is ready: ${items.length} pieces placed`, 'Undo', undo);
}

$('resetHallBtn').addEventListener('click', () => {
  Object.assign(HALL, DEFAULT_HALL);
  renderDims(); rebuildHall(); scheduleSave(); buzz();
  if (!walkMode) flyTo('aisle');
  toast('Hall size reset to 100 × 20 m');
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
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = clock.elapsedTime;
  if (walkMode) {
    updateWalk(dt);
  } else {
    if (touring) {
      tourTime += dt * 0.2;
      const z = Math.min(HALL.length - 6, HALL.stageLength + 16 + Math.sin(tourTime) * 10);
      camera.position.lerp(new THREE.Vector3(Math.sin(tourTime * 0.7) * Math.min(5.5, HALL.width * 0.28), 2.5 + Math.cos(tourTime * 0.9) * 0.6, z), 0.04);
      controls.target.lerp(new THREE.Vector3(0, HALL.stageHeight + 1.0, HALL.stageLength * 0.5), 0.05);
    } else if (animState) {
      animState.t = Math.min(1, animState.t + dt * 1.3);
      const k = 1 - Math.pow(1 - animState.t, 3);
      camera.position.lerpVectors(animState.sp, animState.ep, k);
      controls.target.lerpVectors(animState.st, animState.et, k);
      if (animState.t >= 1) animState = null;
    }
    controls.update();
  }
  // Candle flicker & selection ring breathing
  if (!reduceMotion) {
    for (const w of placed) {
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
if (S.items?.length) loadItems(S.items);
$('savedLine').textContent = `${placed.length} piece${placed.length === 1 ? '' : 's'} in your hall · saved on this device`;
document.fonts?.ready.then(() => markFontsReady());
animate();
setTimeout(() => {
  bar.style.width = '100%';
  setTimeout(() => $('loader').classList.add('hidden'), 350);
  if (saved.shared) toast('Opened a shared design');
  // Direct link to a ready-made event, e.g. ?event=garden  → set it up straight away
  const wanted = params.get('event');
  if (wanted) {
    const ev = EVENTS.find(e => e.id === wanted || e.link === wanted);
    window.history.replaceState(null, '', location.pathname);   // a reload keeps the user's own changes
    if (ev) setTimeout(() => applyEvent(ev, 'aisle'), 500);
  }
}, 60);
