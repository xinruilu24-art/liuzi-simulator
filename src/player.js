import * as THREE from 'three';
import { W, collide } from './world.js';
import { S, add, seasonOf, dayInfo } from './state.js';
import { makeCharacter } from './models.js';
import { MAP } from './mapdata.js';
import { clamp, lerp } from './util.js';
import { ui } from './ui.js';

export const keys = {};
export const P = {
  x: MAP.spawn.x, z: MAP.spawn.z, ry: 0, vx: 0, vz: 0, speed: 0,
  facing: { x: 0, z: 1 }, running: false, slip: 0, riding: null, char: null,
  cam: new THREE.Vector3(MAP.spawn.x, 0, MAP.spawn.z), typing: false, frozen: false,
};

export function initPlayer() {
  window.addEventListener('keydown', (e) => { keys[e.code] = true; if (e.code === 'Tab') e.preventDefault(); });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  window.addEventListener('blur', () => { for (const k of Object.keys(keys)) keys[k] = false; });
  window.addEventListener('wheel', (e) => { W.zoom = clamp(W.zoom + Math.sign(e.deltaY) * 0.08, 0.55, 1.5); }, { passive: true });
}

export function spawnPlayer(look) {
  if (P.char) W.scene.remove(P.char.group);
  P.char = makeCharacter(look);
  W.scene.add(P.char.group);
  placePlayer(MAP.spawn.x, MAP.spawn.z);
}
export function placePlayer(x, z) {
  P.x = x; P.z = z; P.vx = P.vz = 0; P.riding = null; P.slip = 0;
  P.cam.set(x, 0, z);
  P.char.group.visible = true;
}

export function updatePlayer(dt) {
  const info = dayInfo(), winter = seasonOf() === 1;
  if (P.riding == null) {
    let ix = 0, iz = 0;
    if (!ui.open && !P.typing && !P.frozen) {
      ix = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
      iz = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
    }
    const len = Math.hypot(ix, iz);
    if (len) { ix /= len; iz /= len; }
    P.running = !!len && (keys.ShiftLeft || keys.ShiftRight) && S.energy > 5;
    let sp = P.running ? 10 : 6.2;
    if (winter) sp *= 0.92;
    if (info.weather === 'blizzard') sp *= 0.82;
    if (S.energy < 10) sp *= 0.7;
    if (P.slip > 0) {
      P.slip -= dt; P.vx *= 1 - dt * 0.8; P.vz *= 1 - dt * 0.8;
      P.char.group.rotation.z = Math.sin(P.slip * 14) * 0.35;
    } else {
      P.char.group.rotation.z = 0;
      const k = 1 - Math.exp(-dt * 12);
      P.vx = lerp(P.vx, ix * sp, k); P.vz = lerp(P.vz, iz * sp, k);
    }
    P.x += P.vx * dt; P.z += P.vz * dt;
    collide(P, 0.55);
    P.speed = Math.hypot(P.vx, P.vz);
    if (P.speed > 0.5 && P.slip <= 0) {
      P.facing.x = P.vx / P.speed; P.facing.z = P.vz / P.speed;
      const want = Math.atan2(P.vx, P.vz);
      let d = want - P.ry; d = Math.atan2(Math.sin(d), Math.cos(d));
      P.ry += d * (1 - Math.exp(-dt * 14));
    }
    if (P.running) S.energy = clamp(S.energy - dt * (info.weather === 'hot' ? 3.2 : 2.2), 0, 100);
    // 冬天跑过冰面会滑倒
    if (winter && P.running && P.slip <= 0 && W.ice.some((c) => Math.hypot(c.x - P.x, c.z - P.z) < c.r)) {
      P.slip = 1.2; add('energy', -3, '踩到冰滑了一跤');
    }
  } else P.speed = 0;
  const g = P.char.group;
  g.position.set(P.x, 0, P.z); g.rotation.y = P.ry;
  P.char.animate(dt, P.speed);

  P.cam.x = lerp(P.cam.x, P.x, 1 - Math.exp(-dt * 7)); P.cam.z = lerp(P.cam.z, P.z, 1 - Math.exp(-dt * 7));
  W.camera.position.set(P.cam.x, W.camY * W.zoom, P.cam.z + W.camZ * W.zoom);
  W.camera.lookAt(P.cam.x, 1.2, P.cam.z);
}
