import * as THREE from 'three';
import { MAP, stopPlatform, inAlley, inPark } from './mapdata.js';
import { mat, mesh, box, makeLabel, TreeBatch } from './models.js';
import { mulberry32, clamp, lerp } from './util.js';

export const W = {
  scene: null, camera: null, renderer: null, sun: null, hemi: null, lamp: null,
  colliders: [], circles: [], squash: [], facadeMats: [], roofMats: [],
  bins: [], ice: [], rings: [], poiObjs: {}, seasonal: {},
  season: -1, weather: 'clear', night: 0, zoom: 1, camY: 66, camZ: 44,
};

const PALETTE = [
  { grass: 0xb5c56e, foliage: [0xe0553c, 0xf08e30, 0xf2c544], pine: 0x4a8f62, tip: 0x4a8f62, road: 0x8b90a0, walk: 0xdcd6c8, water: 0x6aaed6, sky: 0xc4e4f2, snow: 0 },
  { grass: 0xf1f5fa, foliage: [0xf6f9fd, 0xeaf1f8, 0xf9fbff], pine: 0x5d9a7c, tip: 0xf6f9fd, road: 0xaab0bc, walk: 0xdde2ea, water: 0xd3e6f0, sky: 0xdde8f1, snow: 0.85 },
  { grass: 0xa9da8c, foliage: [0xf7b7d0, 0xb7e29a, 0xfad2e2], pine: 0x4a9a66, tip: 0x4a9a66, road: 0x8b90a0, walk: 0xdcd6c8, water: 0x74c2e6, sky: 0xc6e9f2, snow: 0 },
  { grass: 0x80c56c, foliage: [0x5fb362, 0x76c46c, 0x4fa55c], pine: 0x3f8f5c, tip: 0x3f8f5c, road: 0x8b90a0, walk: 0xdcd6c8, water: 0x5fb9ea, sky: 0xaadcf7, snow: 0 },
];

let scene, rng;
const M = {};   // 会随季节变色的材质

export function initWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xc4e4f2);
  scene.fog = new THREE.Fog(0xc4e4f2, 130, 300);
  const camera = new THREE.PerspectiveCamera(32, 1, 2, 700);
  const hemi = new THREE.HemisphereLight(0xffffff, 0xc9d6b0, 1.9);
  const sun = new THREE.DirectionalLight(0xfff3dc, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -80; sc.right = 80; sc.top = 80; sc.bottom = -80; sc.near = 1; sc.far = 260;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
  const lamp = new THREE.PointLight(0xffe2a8, 0, 26, 1.6);
  scene.add(hemi, sun, sun.target, lamp);
  Object.assign(W, { scene, camera, renderer, sun, hemi, lamp });
  const resize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize); resize();
  rng = mulberry32(20261226);
  build();
  setSeason(0, 'clear');
}

// ---------- 小工具 ----------
function plane(w, d, material, x, y, z) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
  m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true;
  scene.add(m); return m;
}
const pickR = (arr) => arr[Math.floor(rng() * arr.length)];
function roofMat(color) {
  const m = new THREE.MeshLambertMaterial({ color });
  W.roofMats.push({ m, base: new THREE.Color(color) });
  return m;
}
function facade(wall, kind = 'win') {
  const c = document.createElement('canvas'), e = document.createElement('canvas');
  c.width = c.height = e.width = e.height = 256;
  const ctx = c.getContext('2d'), ex = e.getContext('2d');
  ctx.fillStyle = wall; ctx.fillRect(0, 0, 256, 256);
  ex.fillStyle = '#000'; ex.fillRect(0, 0, 256, 256); ex.fillStyle = '#fff';
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const x = i * 64, y = j * 64, lit = rng() < 0.6;
    if (kind === 'glass') {
      ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fillRect(x + 4, y + 4, 56, 56);
      if (lit) ex.fillRect(x + 4, y + 4, 56, 56);
    } else if (kind === 'slit') {
      ctx.fillStyle = '#8fb9cf'; ctx.fillRect(x + 24, y + 8, 16, 46);
      if (lit) ex.fillRect(x + 24, y + 8, 16, 46);
    } else {
      ctx.fillStyle = '#fffaf0'; ctx.fillRect(x + 15, y + 11, 34, 40);
      ctx.fillStyle = '#9fcfe8'; ctx.fillRect(x + 18, y + 14, 28, 34);
      ctx.fillStyle = '#fffaf0'; ctx.fillRect(x + 31, y + 14, 2, 34);
      if (lit) ex.fillRect(x + 18, y + 14, 28, 34);
    }
  }
  const tex = new THREE.CanvasTexture(c), etex = new THREE.CanvasTexture(e);
  tex.colorSpace = THREE.SRGBColorSpace;
  for (const t of [tex, etex]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  const m = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffd58a, emissiveMap: etex, emissiveIntensity: 0 });
  W.facadeMats.push(m);
  return m;
}
// 外墙贴图按窗格平铺的方盒子
function tiledBox(w, h, d, side, top) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, su = [d, d, 0, 0, w, w];
  for (let f = 0; f < 6; f++) {
    if (f === 2 || f === 3) continue;
    const U = Math.max(1, Math.round(su[f] / 3.2)) / 4, V = Math.max(1, Math.round(h / 3)) / 4;
    for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, uv.getX(k) * U, uv.getY(k) * V); }
  }
  const m = new THREE.Mesh(g, [side, side, top, top, side, side]);
  m.position.y = h / 2; m.castShadow = true; m.receiveShadow = true;
  return m;
}
function prismGeo(w, h, d) {
  const a = w / 2, b = d / 2;
  const v = [
    -a, 0, -b, -a, 0, b, 0, h, b, -a, 0, -b, 0, h, b, 0, h, -b,
    a, 0, b, a, 0, -b, 0, h, -b, a, 0, b, 0, h, -b, 0, h, b,
    -a, 0, b, a, 0, b, 0, h, b,
    a, 0, -b, -a, 0, -b, 0, h, -b,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}
function register(g, x, z, w, d, h, opt = {}) {
  g.position.set(x, 0, z); scene.add(g);
  if (!opt.noCollide) W.colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
  if (h > 6.6 && !opt.noSquash) W.squash.push({ g, minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, h, s: 1 });
  return g;
}
const hitsCollider = (x, z, pad = 0) => W.colliders.some((c) => x > c.minX - pad && x < c.maxX + pad && z > c.minZ - pad && z < c.maxZ + pad);

// ---------- 普通楼房 ----------
let F;   // 外墙材质库
function house(x, z, w, d, face) {
  const g = new THREE.Group(), h = 5.2 + rng() * 1.5, ns = face === 'n' || face === 's';
  g.add(tiledBox(w, h, d, pickR(F.brick), F.top));
  const roof = new THREE.Mesh(prismGeo((ns ? w : d) + 0.7, 2.2 + rng() * 0.8, (ns ? d : w) + 0.7), pickR(F.roofs));
  roof.position.y = h; roof.castShadow = true; if (!ns) roof.rotation.y = Math.PI / 2;
  g.add(roof);
  const dm = pickR(F.doors), off = (rng() - 0.5) * (ns ? w : d) * 0.4;
  if (face === 's') g.add(box(1.2, 2.1, 0.2, dm, off, 1.05, d / 2 + 0.05, false));
  if (face === 'n') g.add(box(1.2, 2.1, 0.2, dm, off, 1.05, -d / 2 - 0.05, false));
  if (face === 'e') g.add(box(0.2, 2.1, 1.2, dm, w / 2 + 0.05, 1.05, off, false));
  if (face === 'w') g.add(box(0.2, 2.1, 1.2, dm, -w / 2 - 0.05, 1.05, off, false));
  g.add(box(0.8, 1.6, 0.8, mat(0xa56a5a), ns ? w * 0.25 : 0, h + 1.4, ns ? 0 : d * 0.25));
  register(g, x, z, w, d, h);
}
function shop(x, z, w, d, face) {
  const g = new THREE.Group(), h = 6;
  g.add(tiledBox(w, h, d, pickR(F.shop), F.top));
  const aw = pickR(F.awn), sg = pickR(F.awn);
  if (face === 's' || face === 'n') {
    const k = face === 's' ? 1 : -1;
    g.add(box(w - 0.4, 0.3, 1.5, aw, 0, 3.0, k * (d / 2 + 0.7)));
    g.add(box(w - 1.6, 0.8, 0.25, sg, 0, 4.3, k * (d / 2 + 0.1), false));
  } else {
    const k = face === 'e' ? 1 : -1;
    g.add(box(1.5, 0.3, d - 0.4, aw, k * (w / 2 + 0.7), 3.0, 0));
    g.add(box(0.25, 0.8, d - 1.6, sg, k * (w / 2 + 0.1), 4.3, 0, false));
  }
  register(g, x, z, w, d, h);
}
function tower(x, z, w, d, hMin = 13, hMax = 24) {
  const g = new THREE.Group(), h = hMin + rng() * (hMax - hMin);
  g.add(tiledBox(w, h, d, pickR(F.glass), F.top));
  g.add(box(w * 0.4, 1.4, d * 0.4, mat(0xb9bcc4), 0, h + 0.7, 0));
  register(g, x, z, w, d, h);
}
function mid(x, z, w, d) {
  const g = new THREE.Group(), h = 8 + rng() * 3;
  g.add(tiledBox(w, h, d, pickR(F.mid), F.top));
  g.add(box(w + 0.4, 0.5, d + 0.4, F.top, 0, h + 0.25, 0));
  register(g, x, z, w, d, h);
}
const DEPTH = { house: 9, shop: 9, tower: 14, mid: 12 };
function lot(style, x, z, w, d, face) {
  if (style === 'house') house(x, z, w, d, face);
  else if (style === 'shop') shop(x, z, w, d, face);
  else if (style === 'tower') tower(x, z, w, d);
  else mid(x, z, w, d);
}
function lotWidth(style) {
  return style === 'tower' ? 13 + rng() * 5 : style === 'mid' ? 12 + rng() * 5 : style === 'shop' ? 8 + rng() * 3 : 7 + rng() * 2.5;
}
function fillRow(x0, x1, zc, face, style, skip) {
  let x = x0; const d = DEPTH[style];
  while (x1 - x >= 6) {
    let w = lotWidth(style);
    if (x1 - x - w < 6) w = x1 - x;
    if (!skip([x + 0.6, x + w - 0.6, zc - d / 2, zc + d / 2])) lot(style, x + w / 2, zc, w - 1.2, d, face);
    x += w;
  }
}
function fillCol(z0, z1, xc, face, style, skip) {
  let z = z0; const d = DEPTH[style];
  while (z1 - z >= 6) {
    let w = lotWidth(style);
    if (z1 - z - w < 6) w = z1 - z;
    if (!skip([xc - d / 2, xc + d / 2, z + 0.6, z + w - 0.6])) lot(style, xc, z + w / 2, d, w - 1.2, face);
    z += w;
  }
}
function fillBlock(c, r, st, skip) {
  const [x0, x1] = MAP.cols[c], [z0, z1] = MAP.rows[r], SB = 2.5;
  let zn = z0 + SB, zs = z1 - SB;
  if (st.n) { const d = DEPTH[st.n]; fillRow(x0 + SB, x1 - SB, z0 + SB + d / 2, 'n', st.n, skip); zn = z0 + SB + d + 1.5; }
  if (st.s) { const d = DEPTH[st.s]; fillRow(x0 + SB, x1 - SB, z1 - SB - d / 2, 's', st.s, skip); zs = z1 - SB - d - 1.5; }
  if (st.w && zs - zn >= 6) fillCol(zn, zs, x0 + SB + DEPTH[st.w] / 2, 'w', st.w, skip);
  if (st.e && zs - zn >= 6) fillCol(zn, zs, x1 - SB - DEPTH[st.e] / 2, 'e', st.e, skip);
}

// ---------- 搭建整张地图 ----------
function build() {
  M.grass = new THREE.MeshLambertMaterial({ color: 0xb5c56e });
  M.walk = new THREE.MeshLambertMaterial({ color: 0xdcd6c8 });
  M.road = new THREE.MeshLambertMaterial({ color: 0x8b90a0 });
  M.water = new THREE.MeshLambertMaterial({ color: 0x6aaed6 });
  M.foliage = [0, 1, 2].map(() => new THREE.MeshLambertMaterial({ color: 0x5fb362, flatShading: true }));
  M.pine = new THREE.MeshLambertMaterial({ color: 0x3f8f5c, flatShading: true });
  M.pineTip = new THREE.MeshLambertMaterial({ color: 0x3f8f5c, flatShading: true });
  M.trunk = mat(0x8a6548);
  M.lampBulb = new THREE.MeshLambertMaterial({ color: 0xfff6d8, emissive: 0xffdf9a, emissiveIntensity: 0 });
  F = {
    brick: ['#c9604f', '#d98e5f', '#e3c58f', '#8fb5a8', '#efe2c8', '#b97a6a'].map((c) => facade(c)),
    shop: ['#f2e3c2', '#e9b9a5', '#bcd6c9', '#f0d488'].map((c) => facade(c)),
    glass: ['#7fb9cc', '#8cc5b8', '#93b4d6'].map((c) => facade(c, 'glass')),
    mid: ['#c8b8a2', '#d9a98f', '#b9c2cc'].map((c) => facade(c)),
    stone: facade('#e6d3ad'), concrete: facade('#d6cfc2', 'slit'), cream: facade('#f6ecd2'), teal: facade('#79c2bd', 'glass'),
    top: roofMat(0xcfc8ba),
    roofs: [0x5f6475, 0x8a5a44, 0x4f7f86, 0xa5524a].map((c) => roofMat(c)),
    doors: [0x7a4b3a, 0x3f6f8f, 0xc94f4f, 0x3f7f5f].map((c) => mat(c)),
    awn: [0xd8343e, 0x3f8f7f, 0xf0a23c, 0x4f6fbf, 0xe26f9f].map((c) => mat(c)),
  };

  // 地面
  plane(520, 316, M.grass, -10, 0, -72);
  plane(300, 8, mat(0xc9a67a), -10, 0.04, 82);                       // 湖边木栈道
  const water = plane(520, 160, M.water, -10, -0.25, 166); water.receiveShadow = false;
  for (const c of [4]) for (const r of ['A', 'B', 'C', 'D']) {            // 市中心铺地
    const [x0, x1] = MAP.cols[c], [z0, z1] = MAP.rows[r];
    plane(x1 - x0, z1 - z0, M.walk, (x0 + x1) / 2, 0.02, (z0 + z1) / 2);
  }
  plane(51, 21, M.walk, 52.5, 0.02, 67.5);
  for (const r of MAP.ew) { plane(300, 14, M.walk, -10, 0.04, r.z); plane(300, 9, M.road, -10, 0.06, r.z); }
  for (const r of MAP.ns) { plane(14, 196, M.walk, r.x, 0.04, -18); plane(9, 196, M.road, r.x, 0.06, -18); }
  const rail = mat(0x5b6070);
  for (const o of [-2.3, -0.9, 0.9, 2.3]) {
    plane(0.18, 62, rail, -45 + o, 0.08, -40);
    plane(127, 0.18, rail, 17.5, 0.08, -10 + o);
  }

  // 预留给特殊建筑的空地
  const reserved = [
    [-91, -69, -106, -82], [38, 66, -108, -86], [-73, -51, -34, -17], [-62, -52, -68, -59],
    [-30, -14, -31, -17], [27, 78, -38, -17], [95, 125, -40, -17],
  ];
  const skip = (r) => reserved.some((q) => r[0] < q[1] && r[1] > q[0] && r[2] < q[3] && r[3] > q[2]);
  const skipAlley = (r) => skip(r) || (() => {
    const f = [r[0] - r[2], r[0] - r[3], r[1] - r[2], r[1] - r[3]].map((v) => v - 30);
    return Math.min(...f) <= 5.5 && Math.max(...f) >= -5.5;
  })();

  // 北边一排（布鲁尔街以北）
  fillBlock(0, 'A', { s: 'house' }, skip);
  fillBlock(1, 'A', { s: 'house' }, skip);
  fillBlock(2, 'A', { s: 'house' }, skip);
  fillBlock(3, 'A', { s: 'house' }, skip);
  fillBlock(4, 'A', { s: 'tower' }, skip);
  // 布鲁尔街到学院街之间
  fillBlock(0, 'B', { n: 'house', s: 'house' }, skip);
  fillBlock(1, 'B', { n: 'house', s: 'shop', e: 'shop', w: 'house' }, skip);     // 唐人街
  fillBlock(2, 'B', { n: 'house', s: 'shop', e: 'house', w: 'house' }, skipAlley); // 后巷街区
  for (let x = -35; x < 4; x += 9.5) for (let z = -55; z < -31; z += 9.5) {     // 后巷两侧再塞一些小房子
    const r = [x, x + 8.5, z, z + 8.5];
    if (!skipAlley(r) && !W.colliders.some((c) => r[0] < c.maxX + 1 && r[1] > c.minX - 1 && r[2] < c.maxZ + 1 && r[3] > c.minZ - 1)) house(x + 4.25, z + 4.25, 7.6, 7.6, 's');
  }
  fillBlock(3, 'B', { n: 'mid' }, skip);
  fillBlock(4, 'B', { n: 'tower' }, skip);
  // 学院街到皇后街之间
  fillBlock(0, 'C', { n: 'house', s: 'house' }, skip);
  fillBlock(2, 'C', { n: 'house', s: 'house', e: 'house', w: 'house' }, skip);
  fillBlock(4, 'C', { s: 'tower', e: 'tower' }, skip);
  // 湖边
  fillRow(-147, -120, 63, 'n', 'house', skip);
  fillRow(95, 128, 66, 'n', 'tower', skip);

  buildHome(); buildCampus(); buildCafe(); buildGrocery(); buildMall(); buildLandmarks(); buildPark(); buildAlley(); buildTransit();

  // 树
  const trees = new TreeBatch();
  const blocked = (x, z, pad = 5.5) => MAP.pois.some((p) => Math.hypot(p.x - x, p.z - z) < pad)
    || MAP.stations.some((s) => Math.hypot(s.tx - x, s.tz - z) < pad || Math.hypot(s.x - x, s.z - z) < pad)
    || MAP.tram.stops.some((s) => { const p = stopPlatform(s); return Math.hypot(p.x - x, p.z - z) < pad; });
  const tryMaple = (x, z, s) => { if (!blocked(x, z) && !hitsCollider(x, z, 0.5) && !inAlley(x, z)) trees.maple(x, z, s ?? 0.85 + rng() * 0.35, rng); };
  for (const c of Object.keys(MAP.cols)) for (const r of Object.keys(MAP.rows)) {
    const [x0, x1] = MAP.cols[c], [z0, z1] = MAP.rows[r];
    for (let x = x0 + 5; x < x1 - 4; x += 10 + rng() * 3) { tryMaple(x, z0 + 1.1); if (r !== 'D') tryMaple(x + 4, z1 - 1.1); }
    for (let z = z0 + 6; z < z1 - 5; z += 10 + rng() * 3) { tryMaple(x0 + 1.1, z); tryMaple(x1 - 1.1, z + 4); }
    for (let i = 0; i < 7; i++) {            // 街区里面的后院树
      const x = lerp(x0 + 14, x1 - 14, rng()), z = lerp(z0 + 13, z1 - 13, rng());
      if (z1 - z0 > 30 && !inPark(x, z) && !(c === '3' && r === 'C')) tryMaple(x, z);
    }
  }
  for (let i = 0; i < 60; i++) {             // 公园
    const x = lerp(-101, -54, rng()), z = lerp(-1, 41, rng());
    if (Math.hypot((x + 86) / 1.5, z - 26) < 8.5 || Math.abs(x + 70) < 2.6 || Math.abs(z - 18) < 2.6) continue;
    tryMaple(x, z, 0.9 + rng() * 0.5);
  }
  for (let i = 0; i < 26; i++) {             // 校园草坪
    const x = lerp(29, 76, rng()), z = lerp(4, 41, rng());
    if (Math.hypot(x - 52, z - 20) < 6 || Math.abs(x - 52) < 2.4 || Math.abs(z - 20) < 2.4) continue;
    tryMaple(x, z, 0.9 + rng() * 0.4);
  }
  for (let i = 0; i < 46; i++) {             // 湖滨
    const x = lerp(-116, -40, rng()), z = lerp(59, 76, rng());
    if (!hitsCollider(x, z, 1)) (rng() < 0.5 ? trees.pine(x, z, 0.9 + rng() * 0.4) : tryMaple(x, z));
  }
  for (let x = -156; x < 138; x += 6 + rng() * 3) trees.pine(x, -119 - rng() * 5, 1 + rng() * 0.6);
  for (let z = -116; z < 78; z += 6 + rng() * 3) { trees.pine(-154 - rng() * 5, z, 1 + rng() * 0.6); trees.pine(134 + rng() * 5, z, 1 + rng() * 0.6); }
  trees.build(scene, M);
  for (const t of trees.list) W.circles.push({ x: t.x, z: t.z, r: 0.45 });

  // 路灯
  const lamps = [];
  MAP.ew.forEach((r) => { let k = 0; for (let x = -138; x < 122; x += 20) lamps.push([x, r.z + (k++ % 2 ? 6.7 : -6.7)]); });
  MAP.ns.forEach((r) => { let k = 0; for (let z = -104; z < 74; z += 20) lamps.push([r.x + (k++ % 2 ? 6.7 : -6.7), z + 9]); });
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.12, 4.2, 6), mat(0x4a4f5c), lamps.length);
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.34, 10, 8), M.lampBulb, lamps.length);
  const d = new THREE.Object3D();
  lamps.forEach(([x, z], i) => {
    d.position.set(x, 2.1, z); d.updateMatrix(); poles.setMatrixAt(i, d.matrix);
    d.position.set(x, 4.35, z); d.updateMatrix(); bulbs.setMatrixAt(i, d.matrix);
  });
  poles.castShadow = true; scene.add(poles, bulbs);

  // 冬天人行道上的冰面
  const iceGroup = new THREE.Group(), iceMat = new THREE.MeshLambertMaterial({ color: 0xbfe6f7, transparent: true, opacity: 0.8 });
  for (let i = 0; i < 46; i++) {
    const ew = rng() < 0.55, side = rng() < 0.5 ? 5.75 : -5.75;
    const road = ew ? pickR(MAP.ew) : pickR(MAP.ns);
    const x = ew ? lerp(-135, 118, rng()) : road.x + side, z = ew ? road.z + side : lerp(-100, 70, rng());
    if (blocked(x, z, 6)) continue;
    const r = 1.3 + rng() * 0.8, m = new THREE.Mesh(new THREE.CircleGeometry(r, 14), iceMat);
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.09, z); m.scale.set(1.3, 1, 1); iceGroup.add(m);
    W.ice.push({ x, z, r: r * 1.1 });
  }
  scene.add(iceGroup); W.seasonal.ice = iceGroup;

  // 地点标记：招牌和地上的圈
  const ringGeo = new THREE.RingGeometry(1.5, 1.95, 30), ringMat = new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0.9 });
  const mark = (id, text, x, z, y = 6.4) => {
    const label = makeLabel(text); label.position.set(x, y, z); scene.add(label);
    const ring = new THREE.Mesh(ringGeo, ringMat); ring.rotation.x = -Math.PI / 2; ring.position.set(x, 0.11, z); scene.add(ring);
    W.rings.push(ring); W.poiObjs[id] = { label, ring };
  };
  for (const p of MAP.pois) mark(p.id, p.label, p.x, p.z, p.id === 'park' || p.id === 'lake' ? 4.2 : 6.4);
  for (const s of MAP.stations) mark('st-' + s.id, '🚇 ' + s.name, s.tx, s.tz, 5.6);
  for (const s of MAP.tram.stops) { const p = stopPlatform(s); mark('tram-' + s.name, '🚋 ' + s.name, p.x, p.z, 5); }

  buildParticles();
}

function buildHome() {
  const g = new THREE.Group(), w = 16, d = 12, h = 22;
  g.add(tiledBox(w, h, d, F.teal, F.top));
  for (let y = 4.5; y < h - 1; y += 3) g.add(box(w - 2, 0.25, 1.1, mat(0xfffaf0), 0, y, d / 2 + 0.5, false));
  g.add(box(6, 0.35, 3, mat(0xf2c14e), 0, 3.2, d / 2 + 1.5));
  g.add(box(2.4, 2.6, 0.3, mat(0x35475c), 0, 1.3, d / 2 + 0.1, false));
  g.add(box(5, 1.6, 4, mat(0xb9bcc4), 2, h + 0.8, 0));
  register(g, -80, -98, w, d, h);
  plane(8, 10, M.walk, -80, 0.03, -87);
}

function buildCampus() {
  // 教学楼：砂岩色，带钟楼
  const g = new THREE.Group(), w = 28, d = 14, h = 9;
  g.add(tiledBox(w, h, d, F.stone, F.top));
  const roof = new THREE.Mesh(prismGeo(d + 1, 3.4, w + 1), F.roofs[0]); roof.rotation.y = Math.PI / 2; roof.position.y = h; roof.castShadow = true; g.add(roof);
  g.add(tiledBox(5.4, 19, 5.4, F.stone, F.top).translateZ(d / 2 - 2).translateX(0));
  const cap = mesh(new THREE.ConeGeometry(4.6, 5, 4), F.roofs[0], 0, 21.5, d / 2 - 2); cap.rotation.y = Math.PI / 4; g.add(cap);
  const face = mesh(new THREE.CircleGeometry(1.7, 24), mat(0xfffaf0), 0, 15.5, d / 2 + 0.75, false); g.add(face);
  g.add(box(0.18, 1.3, 0.1, mat(0x2a2320), 0, 16, d / 2 + 0.8, false));
  const hand = box(0.18, 0.9, 0.1, mat(0x2a2320), 0.35, 15.5, d / 2 + 0.8, false); hand.rotation.z = -Math.PI / 2; g.add(hand);
  g.add(box(3.4, 4.2, 0.4, mat(0x6b4a3a), 0, 2.1, d / 2 + 0.75, false));
  g.add(box(7, 0.4, 2, mat(0xd9cdb4), 0, 0.2, d / 2 + 1.4));
  for (const x of [-9, 9]) g.add(box(0.5, 6, 0.3, mat(0x35508f), x, 5, d / 2 + 0.2, false));   // 校旗
  register(g, 61, -26, w, d, h);

  // 图书馆：混凝土大块头
  const l = new THREE.Group();
  l.add(tiledBox(13, 9, 11, F.concrete, F.top));
  l.add(box(15, 2.6, 13, mat(0xcfc8ba), 0, 10.3, 0));
  l.add(box(3, 3, 0.3, mat(0x4a5a6c), 0, 1.5, 5.6, false));
  register(l, 36, -25, 13, 11, 11.6);

  // 学院街南边的校园草坪：喷泉、小路
  const path = mat(0xe8dfc9);
  plane(3.4, 44, path, 52, 0.03, 20); plane(49, 3.4, path, 52.5, 0.03, 20);
  const f = new THREE.Group();
  f.add(mesh(new THREE.CylinderGeometry(3.4, 3.7, 0.8, 20), mat(0xd9cdb4), 0, 0.4, 0));
  f.add(mesh(new THREE.CylinderGeometry(2.9, 2.9, 0.2, 20), M.water, 0, 0.82, 0, false));
  f.add(mesh(new THREE.CylinderGeometry(0.4, 0.6, 1.8, 10), mat(0xd9cdb4), 0, 1.5, 0));
  f.add(mesh(new THREE.SphereGeometry(0.7, 12, 10), mat(0xd9cdb4), 0, 2.6, 0));
  f.position.set(52, 0, 20); scene.add(f);
  W.circles.push({ x: 52, z: 20, r: 3.8 });
  // 校门
  for (const x of [48.2, 55.8]) { scene.add(box(1, 4.2, 1, mat(0xe6d3ad), x, 2.1, -1.6)); W.circles.push({ x, z: -1.6, r: 0.7 }); }
  scene.add(box(9, 0.8, 1.2, F.roofs[0], 52, 4.5, -1.6));
}

function buildCafe() {
  const g = new THREE.Group(), w = 12, d = 10, h = 5.6;
  g.add(tiledBox(w, h, d, F.brick[0], F.top));
  for (let i = 0; i < 8; i++) g.add(box(1.5, 0.3, 2, mat(i % 2 ? 0xfffaf0 : 0xd8343e), -5.25 + i * 1.5, 3.1, d / 2 + 0.9));
  g.add(box(1.4, 2.3, 0.25, mat(0x6b4a3a), 0, 1.15, d / 2 + 0.1, false));
  g.add(box(4, 1.2, 0.3, mat(0x5a3a22), 0, 4.6, d / 2 + 0.15, false));
  register(g, -22, -24, w, d, h);
  for (const x of [-27, -17]) {   // 门口的小桌和阳伞
    scene.add(mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.12, 12), mat(0xfffaf0), x, 0.9, -18.1));
    scene.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.4, 6), mat(0x8a6548), x, 1.2, -18.1));
    const u = mesh(new THREE.ConeGeometry(1.5, 0.7, 10), mat(0xf2c14e), x, 2.6, -18.1); scene.add(u);
    W.circles.push({ x, z: -18.1, r: 0.75 });
  }
}

function buildGrocery() {
  const g = new THREE.Group(), w = 18, d = 14, h = 6;
  g.add(tiledBox(w, h, d, F.cream, F.top));
  g.add(box(w + 0.4, 1.4, 0.5, mat(0xc8322e), 0, 5.3, d / 2 + 0.2));
  g.add(box(w - 1, 0.3, 1.8, mat(0xc8322e), 0, 3.3, d / 2 + 0.9));
  g.add(box(3, 2.5, 0.25, mat(0x35475c), 0, 1.25, d / 2 + 0.1, false));
  const lantern = mat(0xe8322e);
  for (let i = 0; i < 7; i++) g.add(mesh(new THREE.SphereGeometry(0.32, 10, 8), lantern, -7.5 + i * 2.5, 2.8, d / 2 + 1.7));
  const crates = [0x6fbf5f, 0xf08e30, 0xe8322e, 0xf2c544];
  [-6.5, -4.6, 4.6, 6.5].forEach((x, i) => { g.add(box(1.5, 0.7, 1.1, mat(0xb98a5a), x, 0.35, d / 2 + 0.8)); g.add(box(1.3, 0.25, 0.9, mat(crates[i]), x, 0.8, d / 2 + 0.8, false)); });
  register(g, -62, -25, w, d, h);
  // 唐人街牌楼，跨在士巴丹拿道上
  const red = mat(0xc8322e), green = mat(0x3f8f6f);
  for (const x of [-53.4, -36.6]) { scene.add(mesh(new THREE.CylinderGeometry(0.5, 0.55, 7.6, 10), red, x, 3.8, -26)); W.circles.push({ x, z: -26, r: 0.7 }); }
  scene.add(box(19, 0.9, 1.1, red, -45, 7.4, -26));
  scene.add(box(21, 0.5, 2.2, green, -45, 8.2, -26));
  scene.add(box(9, 0.5, 1.8, green, -45, 9.4, -26));
  scene.add(box(7.5, 0.8, 0.9, red, -45, 8.8, -26));
}

function buildMall() {
  const g = new THREE.Group(), w = 26, d = 18, h = 12;
  g.add(tiledBox(w, h, d, F.glass[2], F.top));
  g.add(box(8, 5, 1.4, mat(0xfffaf0), 0, 2.5, d / 2 + 0.5));
  g.add(box(5, 3.6, 0.3, mat(0x35475c), 0, 1.8, d / 2 + 1.25, false));
  g.add(box(w + 0.6, 1, d + 0.6, mat(0xf7c9d8), 0, h + 0.5, 0));
  register(g, 110, -27, w, d, h);
}

function buildLandmarks() {
  // 电视塔
  const t = new THREE.Group(), conc = mat(0xd9d6cf);
  t.add(mesh(new THREE.CylinderGeometry(1.3, 2.8, 44, 12), conc, 0, 22, 0));
  t.add(mesh(new THREE.CylinderGeometry(5.2, 3.4, 2.6, 20), mat(0xc9ced6), 0, 40, 0));
  t.add(mesh(new THREE.CylinderGeometry(4.4, 5.2, 1.6, 20), mat(0x6b7890), 0, 42, 0));
  t.add(mesh(new THREE.CylinderGeometry(2.4, 3.6, 2.2, 16), conc, 0, 44, 0));
  t.add(mesh(new THREE.CylinderGeometry(0.25, 0.9, 22, 8), conc, 0, 56, 0));
  t.add(mesh(new THREE.SphereGeometry(0.45, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff4a4a }), 0, 67.2, 0, false));
  register(t, 4, 68, 5.6, 5.6, 60, { noSquash: true });
  // 巨蛋体育馆
  const dome = new THREE.Group();
  dome.add(mesh(new THREE.CylinderGeometry(10, 10.4, 3, 28), mat(0xe6e1d6), 0, 1.5, 0));
  const top = mesh(new THREE.SphereGeometry(10, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), roofMat(0xf7f5ef), 0, 3, 0); top.scale.y = 0.55; dome.add(top);
  register(dome, -20, 68, 17, 17, 6, { noCollide: true });
  W.circles.push({ x: -20, z: 68, r: 10.4 });
  // 联合车站
  const u = new THREE.Group();
  u.add(tiledBox(30, 7, 10, F.stone, F.top));
  for (let i = 0; i < 8; i++) u.add(mesh(new THREE.CylinderGeometry(0.5, 0.55, 6.4, 10), mat(0xefe4c8), -12.25 + i * 3.5, 3.2, -5.6));
  u.add(box(30, 1, 2.4, mat(0xefe4c8), 0, 7, -5.6));
  register(u, 48, 68, 30, 11, 7);
  // 博物馆：老楼上插着一块玻璃水晶
  const m = new THREE.Group();
  m.add(tiledBox(20, 8, 11, F.stone, F.top));
  const crystal = new THREE.MeshLambertMaterial({ color: 0x9fd6e6, flatShading: true });
  const c1 = mesh(new THREE.OctahedronGeometry(6.5), crystal, -4, 6, 5); c1.rotation.set(0.5, 0.3, 0.2); c1.scale.set(1.3, 1, 0.9); m.add(c1);
  const c2 = mesh(new THREE.OctahedronGeometry(4.6), crystal, 5, 5, 6); c2.rotation.set(0.2, 0.9, 0.5); m.add(c2);
  register(m, 52, -97, 20, 14, 8);
  // 湖上的帆船、长椅、冰淇淋车
  for (const [x, z] of [[-60, 104], [30, 112], [90, 100]]) {
    const b = new THREE.Group();
    b.add(box(1.6, 0.7, 4.4, mat(0xfffaf0), 0, 0.2, 0));
    b.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 5, 5), mat(0x8a6548), 0, 2.8, 0.4));
    const sail = mesh(new THREE.ConeGeometry(1.7, 4.2, 3), mat(0xf7c95c), 0, 3, -0.4); sail.scale.z = 0.15; b.add(sail);
    b.position.set(x, 0, z); scene.add(b);
    (W.seasonal.boats ||= []).push(b);
  }
  for (const [x, z] of [[40, 83.6], [-70, 12.6]]) {
    scene.add(box(3, 0.25, 0.9, mat(0xb98a5a), x, 0.7, z)); scene.add(box(3, 0.8, 0.2, mat(0xb98a5a), x, 1.15, z - 0.45));
  }
  const truck = new THREE.Group();
  truck.add(box(4.6, 2.6, 2.4, mat(0xfad2e2), 0, 1.7, 0));
  truck.add(box(4.8, 0.3, 2.6, mat(0xfffaf0), 0, 3.15, 0));
  truck.add(mesh(new THREE.ConeGeometry(0.5, 1.1, 10), mat(0xf2c98a), 0, 4.6, 0).rotateX(Math.PI));
  truck.add(mesh(new THREE.SphereGeometry(0.6, 12, 10), mat(0xfff0f5), 0, 5.2, 0));
  truck.position.set(14, 0, 83.4); scene.add(truck);
  W.seasonal.truck = truck;
}

function buildPark() {
  const path = mat(0xe8dfc9);
  plane(3.4, 46, path, -70, 0.03, 20); plane(51, 3.4, path, -77.5, 0.03, 18);
  const pond = new THREE.Mesh(new THREE.CircleGeometry(7, 26), M.water);
  pond.rotation.x = -Math.PI / 2; pond.position.set(-86, 0.05, 27); pond.scale.set(1.5, 1, 1); scene.add(pond);
  for (const dx of [-4.5, 0, 4.5]) W.circles.push({ x: -86 + dx, z: 27, r: 6.2 });
}

function buildAlley() {
  const a = plane(73, 6.4, mat(0xb7b0a2), -12.5, 0.035, -42.5);
  a.rotation.z = -Math.PI / 4;
  const green = mat(0x3f6f5f), lid = mat(0x2f4f45);
  for (const t of [0.14, 0.34, 0.55, 0.76, 0.9]) {
    const x = lerp(-38, 13, t) + 2, z = lerp(-68, -17, t) - 2;
    scene.add(box(1.3, 1.3, 1.1, green, x, 0.65, z)); scene.add(box(1.4, 0.15, 1.2, lid, x, 1.37, z, false));
    W.bins.push({ x, z }); W.circles.push({ x, z, r: 0.8 });
  }
  scene.add(box(1.3, 1.3, 1.1, green, -89, 0.65, -84.5)); scene.add(box(1.4, 0.15, 1.2, lid, -89, 1.37, -84.5, false));
  W.bins.push({ x: -89, z: -84.5 }); W.circles.push({ x: -89, z: -84.5, r: 0.8 });
}

function buildTransit() {
  const glass = new THREE.MeshLambertMaterial({ color: 0xa9d6e6, transparent: true, opacity: 0.75 });
  for (const s of MAP.stations) {
    const g = new THREE.Group();
    g.add(box(5, 3, 4, glass, 0, 1.5, 0));
    g.add(box(5.6, 0.4, 4.6, mat(0xc8322e), 0, 3.2, 0));
    g.add(box(0.3, 4.6, 0.3, mat(0x4a4f5c), 2.2, 2.3, s.tz < s.z ? -2.6 : 2.6));
    register(g, s.x, s.z, 5, 4, 3.4);
  }
  for (const s of MAP.tram.stops) {
    const p = stopPlatform(s), g = new THREE.Group();
    g.add(box(0.2, 3.2, 0.2, mat(0x4a4f5c), -1.6, 1.6, 0)); g.add(box(0.2, 3.2, 0.2, mat(0x4a4f5c), 1.6, 1.6, 0));
    g.add(box(4, 0.25, 1.6, mat(0xd8343e), 0, 3.3, 0));
    g.position.set(p.x, 0, p.z - 1.3); scene.add(g);
  }
}

// ---------- 雪、雨、落叶、花瓣 ----------
let P;
function buildParticles() {
  const N = 1300, pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos[i * 3] = (Math.random() - 0.5) * 100; pos[i * 3 + 1] = Math.random() * 36; pos[i * 3 + 2] = (Math.random() - 0.5) * 100; seed[i] = Math.random(); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(16, 16, 14, 0, 7); ctx.fill();
  const m = new THREE.PointsMaterial({ size: 0.5, map: new THREE.CanvasTexture(c), transparent: true, alphaTest: 0.3, depthWrite: false, color: 0xffffff });
  const points = new THREE.Points(g, m); points.frustumCulled = false; scene.add(points);
  P = { points, pos, seed, N, mode: 'none', vy: 5, vx: 0, sway: 1 };
}
function setParticles(mode) {
  const cfg = {
    none: null,
    snow: { color: 0xffffff, size: 0.55, vy: 5, vx: 1, sway: 1.5, n: 900 },
    blizzard: { color: 0xffffff, size: 0.6, vy: 8, vx: 13, sway: 2, n: 1300 },
    rain: { color: 0xa9cfe8, size: 0.28, vy: 40, vx: 1, sway: 0, n: 1000 },
    storm: { color: 0x9fc4e0, size: 0.3, vy: 48, vx: 7, sway: 0, n: 1300 },
    leaves: { color: 0xe8853a, size: 0.6, vy: 1.8, vx: 1.6, sway: 2.2, n: 240 },
    petals: { color: 0xf9c4d8, size: 0.48, vy: 1.4, vx: 1.2, sway: 2, n: 280 },
  }[mode];
  P.mode = mode; P.points.visible = !!cfg;
  if (!cfg) return;
  P.points.material.color.setHex(cfg.color); P.points.material.size = cfg.size;
  P.vy = cfg.vy; P.vx = cfg.vx; P.sway = cfg.sway;
  P.points.geometry.setDrawRange(0, cfg.n);
}

// ---------- 季节 ----------
export function setSeason(i, weather = 'clear') {
  W.weather = weather;
  setParticles(weather === 'snow' || weather === 'blizzard' || weather === 'rain' || weather === 'storm' ? weather
    : i === 0 ? 'leaves' : i === 2 ? 'petals' : 'none');
  if (W.season === i) return;
  W.season = i;
  const p = PALETTE[i];
  M.grass.color.setHex(p.grass); M.road.color.setHex(p.road); M.walk.color.setHex(p.walk); M.water.color.setHex(p.water);
  M.foliage.forEach((m, k) => m.color.setHex(p.foliage[k]));
  M.pine.color.setHex(p.pine); M.pineTip.color.setHex(p.tip);
  const white = new THREE.Color(0xf6f9fd);
  for (const r of W.roofMats) r.m.color.copy(r.base).lerp(white, p.snow);
  W.seasonal.ice.visible = i === 1;
  W.seasonal.truck.visible = i === 3;
  for (const b of W.seasonal.boats) b.visible = i !== 1;
  const ic = W.poiObjs.icecream; ic.label.visible = ic.ring.visible = i === 3;
}

// ---------- 每帧更新：昼夜、阴影、挡视线的楼压扁、粒子 ----------
const cA = new THREE.Color(), cB = new THREE.Color();
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export function updateWorld(dt, target, minutes, time) {
  const sunset = [18.5, 17, 19.5, 21][W.season] * 60;
  const n = smooth((minutes - (sunset - 50)) / 100), dusk = Math.max(0, 1 - Math.abs(minutes - sunset) / 60);
  W.night = n;
  const gloomy = W.weather !== 'clear' && W.weather !== 'hot' && W.weather !== 'windy';
  cA.setHex(PALETTE[W.season].sky);
  if (gloomy) cA.lerp(cB.setHex(0xc3ccd4), 0.6);
  cA.lerp(cB.setHex(0xffc49a), dusk * 0.6).lerp(cB.setHex(0x1f2747), n);
  W.scene.background.copy(cA); W.scene.fog.color.copy(cA);
  const fz = Math.max(1, W.zoom) * (W.debugNoFog ? 100 : 1);
  W.scene.fog.near = (W.weather === 'blizzard' ? 60 : 150) * fz; W.scene.fog.far = (W.weather === 'blizzard' ? 170 : 330) * fz;
  W.hemi.intensity = lerp(gloomy ? 1.75 : 1.9, 0.62, n);
  W.hemi.color.setHex(0xffffff).lerp(cB.setHex(0x8fa4e6), n);
  W.sun.intensity = lerp(gloomy ? 1.3 : 2.4, 0.28, n);
  W.sun.color.setHex(0xfff3dc).lerp(cB.setHex(0xff9a5c), dusk * 0.7).lerp(cB.setHex(0x9fb4ff), n);
  W.sun.target.position.set(target.x, 0, target.z);
  W.sun.position.set(target.x - 45, 90, target.z + 38);
  W.lamp.position.set(target.x, 5, target.z + 1); W.lamp.intensity = n * 60;
  for (const m of W.facadeMats) m.emissiveIntensity = n * 0.95;
  M.lampBulb.emissiveIntensity = n * 2;

  // 挡住玩家的高楼压扁
  const K = W.camY / W.camZ;
  for (const b of W.squash) {
    const dz = b.minZ - target.z;
    const occ = target.x > b.minX - 1.6 && target.x < b.maxX + 1.6 && dz > -1 && dz < (b.h - 2.2) / K;
    const want = occ ? clamp((1 + Math.max(0, dz) * K) / b.h, 0.08, 1) : 1;
    b.s = lerp(b.s, want, 1 - Math.exp(-dt * 9));
    b.g.scale.y = b.s;
  }
  const pulse = 1 + Math.sin(time * 3) * 0.06;
  for (const r of W.rings) r.scale.set(pulse, pulse, 1);

  if (P.points.visible) {
    const pos = P.pos, n3 = P.points.geometry.drawRange.count;
    for (let i = 0; i < n3; i++) {
      const k = i * 3, s = P.seed[i];
      pos[k + 1] -= P.vy * (0.7 + s * 0.6) * dt;
      pos[k] += (P.vx + Math.sin(time * 1.3 + s * 40) * P.sway) * dt;
      pos[k + 2] += Math.cos(time * 1.1 + s * 30) * P.sway * 0.6 * dt;
      if (pos[k + 1] < 0) pos[k + 1] += 36;
      if (pos[k] < target.x - 50) pos[k] += 100; else if (pos[k] > target.x + 50) pos[k] -= 100;
      if (pos[k + 2] < target.z - 50) pos[k + 2] += 100; else if (pos[k + 2] > target.z + 50) pos[k + 2] -= 100;
    }
    P.points.geometry.attributes.position.needsUpdate = true;
  }
}

// ---------- 碰撞 ----------
export function collide(p, r) {
  for (const c of W.colliders) {
    const nx = clamp(p.x, c.minX, c.maxX), nz = clamp(p.z, c.minZ, c.maxZ);
    const dx = p.x - nx, dz = p.z - nz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = nx + (dx / d) * r; p.z = nz + (dz / d) * r; }
    else {
      const l = p.x - c.minX, rr = c.maxX - p.x, t = p.z - c.minZ, b = c.maxZ - p.z, m = Math.min(l, rr, t, b);
      if (m === l) p.x = c.minX - r; else if (m === rr) p.x = c.maxX + r; else if (m === t) p.z = c.minZ - r; else p.z = c.maxZ + r;
    }
  }
  for (const c of W.circles) {
    const dx = p.x - c.x, dz = p.z - c.z, rr = r + c.r, d2 = dx * dx + dz * dz;
    if (d2 < rr * rr && d2 > 1e-8) { const d = Math.sqrt(d2); p.x = c.x + (dx / d) * rr; p.z = c.z + (dz / d) * rr; }
  }
  const b = MAP.bounds;
  p.x = clamp(p.x, b.minX, b.maxX); p.z = clamp(p.z, b.minZ, b.maxZ);
}
export function isFree(x, z, r = 0.8) {
  const b = MAP.bounds;
  if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return false;
  return !hitsCollider(x, z, r) && !W.circles.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + r);
}
