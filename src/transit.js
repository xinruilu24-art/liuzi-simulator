import { MAP, tramPoint, stopPlatform } from './mapdata.js';
import { S, dayInfo, add, FARE, advance, seasonOf } from './state.js';
import { makeStreetcar } from './models.js';
import { W } from './world.js';
import { P, placePlayer } from './player.js';
import { ui } from './ui.js';
import { sleep } from './util.js';

const STOPS = MAP.tram.stops;
function buildTimeline(v, dwell) {
  const segs = []; let t = 0;
  const push = (type, a, b, dur, dir) => { segs.push({ type, a, b, dir, t0: t, t1: t + dur }); t += dur; };
  for (let i = 0; i < STOPS.length; i++) {
    push('dwell', i, i, dwell, 1);
    if (i < STOPS.length - 1) push('move', i, i + 1, (STOPS[i + 1].s - STOPS[i].s) / v, 1);
  }
  for (let i = STOPS.length - 1; i > 0; i--) {
    push('move', i, i - 1, (STOPS[i].s - STOPS[i - 1].s) / v, -1);
    if (i - 1 > 0) push('dwell', i - 1, i - 1, dwell, -1);
  }
  return { T: t, segs };
}
const TL = { normal: { tl: buildTimeline(14, 3), count: 2 }, delay: { tl: buildTimeline(8, 5), count: 1 }, down: { tl: buildTimeline(14, 3), count: 0 } };

// 街车的位置只由游戏时间决定，所以联机时每个人看到的车都在同一个地方
function carAt(k, tg) {
  const { tl, count } = TL[dayInfo().streetcar];
  if (k >= count) return null;
  const tt = (((tg + (k * tl.T) / count) % tl.T) + tl.T) % tl.T;
  const seg = tl.segs.find((s) => tt >= s.t0 && tt < s.t1) || tl.segs[0];
  let s = STOPS[seg.a].s;
  if (seg.type === 'move') { let f = (tt - seg.t0) / (seg.t1 - seg.t0); f = f * f * (3 - 2 * f); s += (STOPS[seg.b].s - s) * f; }
  const p = tramPoint(s), hx = p.tx * seg.dir, hz = p.tz * seg.dir;
  return { x: p.x - hz * 1.5, z: p.z + hx * 1.5, ry: Math.atan2(hx, hz), stop: seg.type === 'dwell' ? seg.a : -1, dir: seg.dir };
}
const now = () => S.day * 1440 + S.minutes;

const cars = [];
export const tramPositions = [];
export function initTransit() {
  for (let k = 0; k < 2; k++) { const g = makeStreetcar(); W.scene.add(g); cars.push({ g, ry: 0, st: null }); }
}

export function updateTransit(dt) {
  tramPositions.length = 0;
  cars.forEach((c, k) => {
    const st = carAt(k, now());
    c.st = st; c.g.visible = !!st;
    if (!st) return;
    let d = st.ry - c.ry; d = Math.atan2(Math.sin(d), Math.cos(d));
    c.ry += d * Math.min(1, dt * 5);
    c.g.position.set(st.x, 0, st.z); c.g.rotation.y = c.ry;
    tramPositions.push(st);
  });
  if (P.riding != null) {
    const c = cars[P.riding];
    if (!c.st) { alight(nearestStop(P.x, P.z).i); return; }
    P.x = c.st.x; P.z = c.st.z; P.cam.x += 0;
    S.energy = Math.min(100, S.energy + dt * 0.8);
  }
}

function nearestStop(x, z) {
  let best = null;
  STOPS.forEach((s, i) => { const p = stopPlatform(s), d = Math.hypot(p.x - x, p.z - z); if (!best || d < best.d) best = { i, d, p, s }; });
  return best;
}
function eta(i) {
  const { tl, count } = TL[dayInfo().streetcar];
  if (!count) return null;
  for (let t = 0; t <= tl.T; t += 0.5) for (let k = 0; k < count; k++) if (carAt(k, now() + t).stop === i) return t;
  return null;
}
function alight(i) {
  const p = stopPlatform(STOPS[i]);
  placePlayer(p.x, p.z + 0.2);
  ui.toast(`在${STOPS[i].name}下车`);
}

// 给主循环用：当前能不能和街车互动，提示文字是什么
export function tramHint() {
  if (P.riding != null) {
    const st = cars[P.riding].st;
    if (st && st.stop >= 0) return `到站：${STOPS[st.stop].name}，下车`;
    return null;
  }
  const n = nearestStop(P.x, P.z);
  if (n.d > 5) return null;
  if (dayInfo().streetcar === 'down') return '街车今天停运';
  const k = cars.findIndex((c) => c.st && c.st.stop === n.i);
  if (k >= 0) return `上街车（${S.pass === seasonOf() ? '月票' : '$3.3'}）`;
  const e = eta(n.i);
  return e == null ? '街车今天停运' : `等街车：下一班约 ${Math.max(1, Math.round(e))} 分钟`;
}
export function ridingInfo() {
  if (P.riding == null) return null;
  const st = cars[P.riding].st;
  if (!st) return null;
  return st.stop >= 0 ? `🚋 到站：${STOPS[st.stop].name}（按 E 下车）` : '🚋 街车行驶中，到站后按 E 下车';
}
export function tramInteract() {
  if (P.riding != null) {
    const st = cars[P.riding].st;
    if (st && st.stop >= 0) alight(st.stop);
    return true;
  }
  const n = nearestStop(P.x, P.z);
  if (n.d > 5) return false;
  const k = cars.findIndex((c) => c.st && c.st.stop === n.i);
  if (k < 0) return true;
  if (!payFare('街车车费')) return true;
  P.riding = k; P.char.group.visible = false; P.vx = P.vz = 0;
  ui.toast('上车了，找了个靠窗的位置');
  return true;
}
function payFare(why) {
  if (S.pass === seasonOf()) return true;
  if (S.money < FARE) { ui.toast('钱不够买车票', 'bad'); return false; }
  add('money', -FARE, why);
  return true;
}

// ---------- 地铁 ----------
export async function useSubway(station) {
  const info = dayInfo();
  if (info.subway === 'down' && S.minutes < 630) {
    await ui.info('🚇 地铁停运', '广播：因信号故障，本线路暂停服务，预计 10:30 恢复。\n站口贴着告示：请改乘街车，或者走路。');
    return;
  }
  const others = MAP.stations.filter((s) => s.id !== station.id);
  const i = await ui.choose({
    title: `🚇 ${station.name}`,
    text: `票价 ${S.pass === seasonOf() ? '月票免费' : '$3.3'}。${info.subway === 'crowded' ? '今天早高峰很挤，可能要等下一班。' : ''}`,
    options: others.map((s) => ({ label: '去 ' + s.name, desc: `约 ${6 * Math.abs(MAP.stations.indexOf(s) - MAP.stations.indexOf(station)) + 3} 分钟` })),
  });
  if (i < 0) return;
  if (!payFare('地铁车费')) return;
  const dest = others[i];
  let min = 6 * Math.abs(MAP.stations.indexOf(dest) - MAP.stations.indexOf(station)) + 3, note = '';
  if (info.subway === 'crowded' && S.minutes > 470 && S.minutes < 570 && Math.random() < 0.55) { min += 8; note = '车门一开全是人，挤不上去，等了下一班。'; }
  else if (Math.random() < 0.07) { min += 12; note = '列车在隧道里临时停车：前方有乘客触发了紧急警报。'; }
  await ui.custom((box, done) => {
    box.innerHTML = `<h2>🚇 开往${dest.name}</h2><p>${note || '车厢里很安静，大家都在看手机。'}</p><div class="bar time"><i id="sub-bar" style="width:0%"></i></div>`;
    const dur = S.mp ? (min / 1.5) * 1000 : 1400, bar = document.getElementById('sub-bar');
    bar.style.transition = `width ${dur}ms linear`;
    setTimeout(() => { bar.style.width = '100%'; }, 30);
    setTimeout(done, dur);
  });
  advance(min);
  placePlayer(dest.tx, dest.tz);
  ui.toast(`到${dest.name}了`);
  await sleep(0);
}
