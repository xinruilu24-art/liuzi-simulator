import * as THREE from 'three';

const matCache = new Map();
export function mat(color, flat = false) {
  const key = color + (flat ? 'f' : '');
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshLambertMaterial({ color, flatShading: flat }));
  return matCache.get(key);
}
const G = {};
const geo = (name, make) => (G[name] ||= make());

export function mesh(geometry, material, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = shadow; m.receiveShadow = true;
  return m;
}
export const box = (w, h, d, material, x, y, z, shadow) => mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z, shadow);

// 文字标签（永远朝向镜头）
export function makeLabel(text, { bg = '#fffaf0', fg = '#3a3226', size = 1.6, border = '#3a3226' } = {}) {
  const c = document.createElement('canvas'), ctx = c.getContext('2d');
  const font = 'bold 44px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 44, h = 72;
  c.width = w; c.height = h;
  ctx.font = font;
  ctx.fillStyle = bg; ctx.strokeStyle = border; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.roundRect(3, 3, w - 6, h - 6, 22); ctx.fill(); ctx.stroke();
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 3);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.set((w / h) * size, size, 1);
  sp.renderOrder = 10;
  return sp;
}

// ---------- 小人 ----------
export function makeCharacter(look = {}) {
  const root = new THREE.Group();
  const skin = mat(look.skin ?? 0xffe0c8);
  const shirtMat = mat(look.shirt ?? 0x6fb3e0), pants = mat(look.pants ?? 0x4d5b7c);
  const hairMat = mat(look.hood ? (look.shirt ?? 0x3a3a46) : (look.hair ?? 0x2e2620));

  const legGeo = geo('leg', () => new THREE.CapsuleGeometry(0.12, 0.22, 4, 8).translate(0, -0.23, 0));
  const armGeo = geo('arm', () => new THREE.CapsuleGeometry(0.09, 0.26, 4, 8).translate(0, -0.2, 0));
  const legL = mesh(legGeo, pants, -0.16, 0.5, 0), legR = mesh(legGeo, pants, 0.16, 0.5, 0);
  const torso = mesh(geo('torso', () => new THREE.CylinderGeometry(0.27, 0.38, 0.6, 14)), shirtMat, 0, 0.78, 0);
  const armL = mesh(armGeo, shirtMat, -0.4, 1.02, 0), armR = mesh(armGeo, shirtMat, 0.4, 1.02, 0);
  armL.rotation.z = -0.22; armR.rotation.z = 0.22;
  const head = mesh(geo('head', () => new THREE.SphereGeometry(0.5, 22, 16)), skin, 0, 1.52, 0);
  head.scale.set(1.05, 0.95, 1);
  const hair = mesh(geo('hair', () => new THREE.SphereGeometry(0.54, 22, 12, 0, Math.PI * 2, 0, 1.85)), hairMat, 0, 1.53, 0);
  hair.scale.set(1.06, 0.97, 1.03); hair.rotation.x = -0.42;
  const eyeGeo = geo('eye', () => new THREE.SphereGeometry(0.06, 10, 8));
  const eyeM = mat(0x2a2320);
  const eyeL = mesh(eyeGeo, eyeM, -0.18, 1.5, 0.455, false), eyeR = mesh(eyeGeo, eyeM, 0.18, 1.5, 0.455, false);
  eyeL.scale.set(1, 1.35, 0.5); eyeR.scale.set(1, 1.35, 0.5);
  const cheekGeo = geo('cheek', () => new THREE.SphereGeometry(0.08, 10, 8));
  const cheekM = mat(0xff9e9e);
  const chL = mesh(cheekGeo, cheekM, -0.3, 1.37, 0.39, false), chR = mesh(cheekGeo, cheekM, 0.3, 1.37, 0.39, false);
  chL.scale.set(1, 0.65, 0.3); chR.scale.set(1, 0.65, 0.3);
  const pack = mesh(geo('pack', () => new THREE.BoxGeometry(0.44, 0.46, 0.22)), mat(look.pack ?? 0xf2c14e), 0, 0.84, -0.36);
  root.add(legL, legR, torso, armL, armR, head, hair, eyeL, eyeR, chL, chR);
  if (!look.noPack) root.add(pack);

  // 冬天的毛线帽和围巾
  const beanie = mesh(geo('beanie', () => new THREE.SphereGeometry(0.565, 18, 10, 0, Math.PI * 2, 0, 1.3)), mat(look.beanie ?? 0xe8574f), 0, 1.55, 0);
  beanie.scale.set(1.06, 0.97, 1.03); beanie.rotation.x = -0.3;
  const pom = mesh(geo('pom', () => new THREE.SphereGeometry(0.14, 10, 8)), mat(0xfffaf0), 0, 2.12, -0.12);
  const scarf = mesh(geo('scarf', () => new THREE.TorusGeometry(0.3, 0.1, 8, 18).rotateX(Math.PI / 2)), mat(look.beanie ?? 0xe8574f), 0, 1.1, 0);
  const winterKit = new THREE.Group(); winterKit.add(beanie, pom, scarf); winterKit.visible = false;
  root.add(winterKit);

  root.scale.setScalar(1.3);
  let phase = Math.random() * 6;
  const coatMat = mat(0xf7f1e3);
  return {
    group: root,
    setOutfit({ winter = false, coat = false } = {}) {
      winterKit.visible = winter;
      const m = winter && coat ? coatMat : shirtMat;
      torso.material = m; armL.material = m; armR.material = m;
      torso.scale.set(winter && coat ? 1.22 : 1, 1, winter && coat ? 1.22 : 1);
    },
    animate(dt, speed) {
      if (speed > 0.3) {
        phase += dt * (6 + speed * 1.1);
        const s = Math.sin(phase) * Math.min(0.9, 0.35 + speed * 0.06);
        legL.rotation.x = s; legR.rotation.x = -s;
        armL.rotation.x = -s * 0.8; armR.rotation.x = s * 0.8;
        torso.position.y = 0.78 + Math.abs(Math.cos(phase)) * 0.04;
      } else {
        phase += dt * 2;
        legL.rotation.x *= 0.8; legR.rotation.x *= 0.8; armL.rotation.x *= 0.8; armR.rotation.x *= 0.8;
        torso.position.y = 0.78 + Math.sin(phase) * 0.012;
      }
    },
  };
}

// ---------- 树（合批绘制） ----------
export class TreeBatch {
  constructor() { this.trunks = []; this.blobs = [[], [], []]; this.cones = []; this.tips = []; this.list = []; }
  maple(x, z, s = 1, rng = Math.random) {
    const v = Math.floor(rng() * 3), h = 2.2 * s;
    this.trunks.push([x, h / 2, z, 0.32 * s, h, 0.32 * s]);
    const r = 1.55 * s;
    this.blobs[v].push([x, h + r * 0.55, z, r, r * 0.9, r, rng() * 6]);
    this.blobs[v].push([x + r * 0.55, h + r * 0.2, z + r * 0.15, r * 0.68, r * 0.62, r * 0.68, rng() * 6]);
    this.blobs[v].push([x - r * 0.5, h + r * 0.3, z - r * 0.25, r * 0.72, r * 0.66, r * 0.72, rng() * 6]);
    this.list.push({ x, z, r: 0.4 * s });
  }
  pine(x, z, s = 1) {
    this.trunks.push([x, 0.5 * s, z, 0.28 * s, 1.0 * s, 0.28 * s]);
    this.cones.push([x, 1.9 * s, z, 1.5 * s, 2.2 * s, 1.5 * s]);
    this.cones.push([x, 3.1 * s, z, 1.15 * s, 1.9 * s, 1.15 * s]);
    this.tips.push([x, 4.2 * s, z, 0.8 * s, 1.6 * s, 0.8 * s]);
    this.list.push({ x, z, r: 0.4 * s });
  }
  build(scene, m) {
    const d = new THREE.Object3D();
    const make = (geometry, material, arr) => {
      if (!arr.length) return;
      const im = new THREE.InstancedMesh(geometry, material, arr.length);
      arr.forEach((t, i) => {
        d.position.set(t[0], t[1], t[2]); d.scale.set(t[3], t[4], t[5]); d.rotation.set(0, t[6] || 0, 0);
        d.updateMatrix(); im.setMatrixAt(i, d.matrix);
      });
      im.castShadow = true; im.receiveShadow = true;
      scene.add(im);
    };
    make(new THREE.CylinderGeometry(0.8, 1, 1, 7), m.trunk, this.trunks);
    this.blobs.forEach((arr, i) => make(new THREE.IcosahedronGeometry(1, 1), m.foliage[i], arr));
    make(new THREE.ConeGeometry(1, 1, 8), m.pine, this.cones);
    make(new THREE.ConeGeometry(1, 1, 8), m.pineTip, this.tips);
  }
}

// ---------- 街车 ----------
export function makeStreetcar() {
  const g = new THREE.Group();
  g.add(box(2.3, 0.5, 9.6, mat(0x3c3f4a), 0, 0.3, 0));
  g.add(box(2.7, 1.5, 11, mat(0xd8343e), 0, 1.25, 0));
  g.add(box(2.74, 0.26, 11.04, mat(0xfffaf0), 0, 0.82, 0, false));
  g.add(box(2.66, 0.95, 10.6, mat(0x35475c), 0, 2.4, 0));
  g.add(box(2.7, 0.3, 11, mat(0xf2efe6), 0, 3.0, 0));
  g.add(box(0.12, 0.9, 2.2, mat(0x3c3f4a), 0, 3.5, -1, false));
  const lamp = new THREE.MeshLambertMaterial({ color: 0xfff2b0, emissive: 0xffe48a, emissiveIntensity: 0.9 });
  for (const z of [-5.52, 5.52]) for (const x of [-0.85, 0.85]) g.add(mesh(new THREE.SphereGeometry(0.16, 8, 6), lamp, x, 1.1, z, false));
  const sign = makeLabel('506 学院街', { bg: '#2b2b33', fg: '#ffd35c', size: 1.0, border: '#2b2b33' });
  sign.position.set(0, 4.3, 0); g.add(sign);
  return g;
}

// ---------- 大鹅和浣熊 ----------
export function makeGoose() {
  const g = new THREE.Group();
  const bodyM = mat(0x8a7560), black = mat(0x26221f), white = mat(0xf4efe4);
  const b = mesh(new THREE.SphereGeometry(0.5, 12, 10), bodyM, 0, 0.6, 0); b.scale.set(0.8, 0.75, 1.3); g.add(b);
  const tail = mesh(new THREE.SphereGeometry(0.22, 8, 6), white, 0, 0.62, -0.62); g.add(tail);
  const neck = mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.75, 8), black, 0, 1.1, 0.42); neck.rotation.x = 0.25; g.add(neck);
  g.add(mesh(new THREE.SphereGeometry(0.16, 10, 8), black, 0, 1.5, 0.55));
  const cheek = mesh(new THREE.SphereGeometry(0.09, 8, 6), white, 0, 1.45, 0.52); cheek.scale.set(1.9, 0.9, 0.9); g.add(cheek);
  const beak = mesh(new THREE.ConeGeometry(0.07, 0.22, 6), black, 0, 1.48, 0.75); beak.rotation.x = Math.PI / 2; g.add(beak);
  for (const x of [-0.16, 0.16]) g.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 5), black, x, 0.15, 0));
  return g;
}
export function makeRaccoon() {
  const g = new THREE.Group();
  const grey = mat(0x8d8f96), dark = mat(0x34343c), light = mat(0xdadbe0);
  const b = mesh(new THREE.SphereGeometry(0.45, 12, 10), grey, 0, 0.42, 0); b.scale.set(0.85, 0.75, 1.2); g.add(b);
  g.add(mesh(new THREE.SphereGeometry(0.3, 12, 10), grey, 0, 0.62, 0.5));
  g.add(box(0.5, 0.12, 0.2, dark, 0, 0.66, 0.72, false));
  g.add(mesh(new THREE.SphereGeometry(0.1, 8, 6), light, 0, 0.55, 0.78, false));
  for (const x of [-0.18, 0.18]) g.add(mesh(new THREE.ConeGeometry(0.09, 0.16, 6), dark, x, 0.92, 0.45));
  for (let i = 0; i < 5; i++) {
    const seg = mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 8), i % 2 ? dark : light, 0, 0.5 + i * 0.07, -0.55 - i * 0.13);
    seg.rotation.x = -1.0; g.add(seg);
  }
  return g;
}
