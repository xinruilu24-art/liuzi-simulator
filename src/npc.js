import { MAP, isDark, nearRoad } from './mapdata.js';
import { S, add, seasonOf } from './state.js';
import { makeCharacter, makeGoose, makeRaccoon } from './models.js';
import { W, collide, isFree } from './world.js';
import { P } from './player.js';
import { ui } from './ui.js';
import { ITEMS, SHIRTS, HAIRS } from './data.js';
import { hooks } from './util.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pickA = (a) => a[Math.floor(Math.random() * a.length)];
const EW = MAP.ew.flatMap((r) => [r.z - 5.75, r.z + 5.75]), NS = MAP.ns.flatMap((r) => [r.x - 5.75, r.x + 5.75]);

const peds = [], geese = [], raccoons = [];
let thief = null, robber = null, thiefCd = 50, robberCd = 20, tipShown = false, force = null;
export const debugThreat = (kind) => { force = kind; };   // 调试用：立刻刷出小偷或劫匪

export function initNpcs() {
  for (let i = 0; i < 16; i++) {
    const char = makeCharacter({ shirt: pickA([...SHIRTS, 0xe8e2d0, 0x7f8fa6]), hair: pickA(HAIRS), pants: pickA([0x4d5b7c, 0x3a3a46, 0x7a6a5a]), noPack: Math.random() < 0.5, beanie: pickA([0x4f6fbf, 0x3f8f7f, 0xf0a23c]) });
    const ew = Math.random() < 0.6;
    const p = { char, axis: ew ? 'x' : 'z', fixed: ew ? pickA(EW) : pickA(NS), pos: ew ? rnd(-130, 115) : rnd(-100, 70), dir: Math.random() < 0.5 ? 1 : -1, speed: rnd(2.6, 4.2) };
    W.scene.add(char.group); peds.push(p);
  }
  const homes = [[-78, 31], [-93, 15], [-80, 37], [-97, 35], [-20, 81.5], [60, 82]];
  for (const [x, z] of homes) { const g = makeGoose(); W.scene.add(g); geese.push({ g, hx: x, hz: z, x, z, tx: x, tz: z, state: 'wander', t: 0, ry: 0 }); }
  for (const b of W.bins) { const g = makeRaccoon(); W.scene.add(g); raccoons.push({ g, hx: b.x + 1.4, hz: b.z + 0.6, x: b.x + 1.4, z: b.z + 0.6, state: 'idle', t: 0, cd: 0 }); }
}
export function setNpcSeason() {
  const winter = seasonOf() === 1;
  for (const p of peds) p.char.setOutfit({ winter, coat: true });
}
export function resetThreats() {
  for (const k of [thief, robber]) if (k) W.scene.remove(k.char.group);
  thief = robber = null; thiefCd = 45; robberCd = 15; ui.alert(null);
}

function moveToward(o, tx, tz, speed, dt) {
  const dx = tx - o.x, dz = tz - o.z, d = Math.hypot(dx, dz);
  if (d < 0.05) return 0;
  const st = Math.min(d, speed * dt);
  o.x += (dx / d) * st; o.z += (dz / d) * st; o.ry = Math.atan2(dx, dz);
  return d;
}

export function updateNpcs(dt) {
  // 路人：沿人行道走，到路口随机拐弯
  for (const p of peds) {
    const prev = p.pos; p.pos += p.dir * p.speed * dt;
    const lim = p.axis === 'x' ? [-138, 120] : [-106, 74];
    if (p.pos < lim[0] || p.pos > lim[1]) { p.dir *= -1; p.pos = Math.min(lim[1], Math.max(lim[0], p.pos)); }
    for (const c of p.axis === 'x' ? NS : EW) {
      if ((prev - c) * (p.pos - c) < 0 && Math.random() < 0.3) {
        const old = p.fixed; p.axis = p.axis === 'x' ? 'z' : 'x'; p.fixed = c; p.pos = old; p.dir = Math.random() < 0.5 ? 1 : -1;
        break;
      }
    }
    const g = p.char.group;
    g.position.set(p.axis === 'x' ? p.pos : p.fixed, 0, p.axis === 'x' ? p.fixed : p.pos);
    g.rotation.y = p.axis === 'x' ? (p.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (p.dir > 0 ? 0 : Math.PI);
    p.char.animate(dt, p.speed);
  }

  const outdoors = P.riding == null && !ui.open;
  // 大鹅：春夏出没，靠太近会追着啄
  const gooseOn = seasonOf() >= 2;
  for (const o of geese) {
    o.g.visible = gooseOn;
    if (!gooseOn) continue;
    const dp = Math.hypot(P.x - o.x, P.z - o.z);
    o.t -= dt;
    if (o.state === 'wander') {
      if (o.t <= 0) { o.tx = o.hx + rnd(-6, 6); o.tz = o.hz + rnd(-3, 3); o.t = rnd(2, 5); }
      moveToward(o, o.tx, o.tz, 1.5, dt);
      if (dp < 4.2 && outdoors) { o.state = 'chase'; o.t = 3.4; ui.toast('大鹅盯上你了，快跑！', 'bad'); }
    } else if (o.state === 'chase') {
      moveToward(o, P.x, P.z, 7.6, dt);
      if (dp < 1.1 && outdoors) {
        add('mood', -4, '被加拿大鹅啄了'); S.energy = Math.max(0, S.energy - 4);
        const d = Math.max(0.1, dp); P.vx += ((P.x - o.x) / d) * 13; P.vz += ((P.z - o.z) / d) * 13;
        o.state = 'cool'; o.t = 7;
      } else if (o.t <= 0) { o.state = 'cool'; o.t = 5; }
    } else {
      moveToward(o, o.hx, o.hz, 3, dt);
      if (o.t <= 0) { o.state = 'wander'; o.t = 0; }
    }
    o.g.position.set(o.x, 0, o.z); o.g.rotation.y = o.ry;
    o.g.position.y = o.state === 'chase' ? Math.abs(Math.sin(performance.now() / 60)) * 0.15 : 0;
  }

  // 浣熊：晚上守着垃圾桶，你手里有食材就来抢
  const racOn = S.minutes >= 1200;
  for (const o of raccoons) {
    o.g.visible = racOn;
    if (!racOn) { o.x = o.hx; o.z = o.hz; o.state = 'idle'; continue; }
    const dp = Math.hypot(P.x - o.x, P.z - o.z), have = Object.keys(S.inv).filter((k) => S.inv[k] > 0);
    o.cd -= dt; o.t -= dt;
    if (o.state === 'idle') {
      if (dp < 6.5 && have.length && o.cd <= 0 && outdoors) { o.state = 'dash'; o.t = 4; }
    } else if (o.state === 'dash') {
      moveToward(o, P.x, P.z, 9.6, dt);
      if (dp < 1 && outdoors && have.length) {
        const k = pickA(have); S.inv[k]--;
        ui.toast(`浣熊抢走了你的${ITEMS[k].name}！`, 'bad'); add('mood', -3);
        o.state = 'back'; o.cd = 25;
      } else if (o.t <= 0 || dp > 15) { o.state = 'back'; o.cd = 8; }
    } else if (moveToward(o, o.hx, o.hz, 8, dt) < 0.3) o.state = 'idle';
    o.g.position.set(o.x, 0, o.z); o.g.rotation.y = o.ry ?? 0;
  }

  updateThief(dt, outdoors);
  updateRobber(dt, outdoors);
}

function spawnChar(look, dist, needDark) {
  for (let i = 0; i < 14; i++) {
    const a = Math.atan2(-P.facing.x, -P.facing.z) + rnd(-0.9, 0.9);
    const x = P.x + Math.sin(a) * dist, z = P.z + Math.cos(a) * dist;
    if (!isFree(x, z, 1) || (needDark && !isDark(x, z))) continue;
    const char = makeCharacter(look);
    char.group.position.set(x, 0, z); W.scene.add(char.group);
    return { char, x, z, ry: 0, t: 0, watch: 0, state: 'go' };
  }
  return null;
}
function place(o, dt, speed) { o.char.group.position.set(o.x, 0, o.z); o.char.group.rotation.y = o.ry; o.char.animate(dt, speed); }
function remove(o) { W.scene.remove(o.char.group); }

function updateThief(dt, outdoors) {
  if (!thief) {
    thiefCd -= dt;
    const ok = outdoors && thiefCd <= 0 && S.money > 60 && !hooks.friendNear() && (S.day > 1 || S.flags.classDone) && !robber;
    if ((ok && Math.random() < dt * (W.night > 0.5 ? 0.05 : 0.025)) || (force === 'thief' && outdoors)) {
      force = null;
      thief = spawnChar({ shirt: 0x3a3a46, hood: true, pants: 0x2a2a32, noPack: true, skin: 0xe8c9a8 }, 19, false);
      if (thief) thiefCd = 75;
    }
    return;
  }
  const o = thief, dx = P.x - o.x, dz = P.z - o.z, d = Math.hypot(dx, dz);
  o.t += dt;
  if (o.state === 'flee') {
    o.x -= (dx / d) * 10 * dt; o.z -= (dz / d) * 10 * dt; o.ry = Math.atan2(-dx, -dz); collide(o, 0.5);
    place(o, dt, 10);
    if (o.t > 4) { remove(o); thief = null; }
    return;
  }
  const watched = d < 17 && (P.facing.x * -dx + P.facing.z * -dz) / d > 0.3;
  const leave = (msg, good) => { o.state = 'flee'; o.t = 0; ui.alert(null); if (msg) ui.toast(msg, good ? 'good' : ''); };
  if (!outdoors) { if (P.riding != null) leave('你上了车，跟着你的人没追上来', true); place(o, dt, 0); return; }
  if (hooks.friendNear()) { leave('看到你有同伴，跟着你的人走开了', true); return; }
  if (d > 36 || o.t > 45) { leave(d > 36 ? '把跟着你的人甩掉了' : null, true); return; }
  ui.alert(d < 17 ? '👀 有人在跟着你：回头盯住他，或者跑远' : null);
  if (watched) {
    o.watch += dt; o.ry = Math.atan2(dz, dx);   // 假装看别处
    place(o, dt, 0);
    if (o.watch > 2.2) { leave('你一直盯着他，小偷悻悻地走了', true); add('mood', 2); }
    return;
  }
  const sp = d > 11 ? 8.8 : 7;
  o.x += (dx / d) * sp * dt; o.z += (dz / d) * sp * dt; o.ry = Math.atan2(dx, dz); collide(o, 0.5);
  place(o, dt, sp);
  if (d < 1.25) {
    const loss = Math.min(S.money, 320, Math.round(40 + S.money * 0.18));
    add('money', -loss, '钱包被偷了'); add('mood', -12); S.lost += loss;
    leave(null);
    if (!tipShown) { tipShown = true; ui.toast('提示：小偷只在你背对他时靠近，回头盯住他就不敢下手'); }
  }
}

function updateRobber(dt, outdoors) {
  if (!robber) {
    robberCd -= dt;
    const forced = force === 'robber' && outdoors;
    if (forced || (outdoors && robberCd <= 0 && W.night > 0.6 && isDark(P.x, P.z) && S.money > 60 && !hooks.friendNear() && !thief && Math.random() < dt * 0.12)) {
      force = null;
      robber = spawnChar({ shirt: 0x26262c, hood: true, pants: 0x1f1f24, noPack: true, skin: 0xd9b99a }, 17, !forced);
      if (robber) { robberCd = 100; robber.lit = 0; ui.toast('黑暗里有人朝你冲过来！', 'bad'); }
    }
    return;
  }
  const o = robber, dx = P.x - o.x, dz = P.z - o.z, d = Math.hypot(dx, dz);
  o.t += dt;
  const end = (msg) => { remove(o); robber = null; ui.alert(null); if (msg) ui.toast(msg, 'good'); };
  if (o.state === 'busy') return;
  if (!outdoors) { place(o, dt, 0); return; }
  if (hooks.friendNear()) return end('同伴赶到了，那个人转身跑了');
  o.lit = isDark(P.x, P.z) ? 0 : o.lit + dt;
  if (o.lit > 1.3 && d > 4) return end('你跑到了有路灯的大街上，那个人没再追来');
  if (o.t > 15 || d > 40) return end('你把他甩掉了');
  ui.alert('🚨 有人冲你来了：往有路灯的大街上跑！');
  o.x += (dx / d) * 8.7 * dt; o.z += (dz / d) * 8.7 * dt; o.ry = Math.atan2(dx, dz); collide(o, 0.5);
  place(o, dt, 8.7);
  if (d < 1.3) { o.state = 'busy'; ui.alert(null); robbed().then(() => { if (robber === o) { remove(o); robber = null; } }); }
}

async function robbed() {
  const loss = Math.min(S.money, 500, Math.max(60, Math.round(S.money * 0.4)));
  const i = await ui.choose({
    title: '🚨 被拦住了', closable: false,
    text: '一个戴兜帽的人挡在你面前："钱包，手机。快点。"',
    options: [
      { label: '把现金给他', desc: `损失约 $${loss}，人没事` },
      { label: '反抗', desc: '可能保住钱，也可能受伤' },
      { label: '大喊救命', desc: '离大路越近越有用' },
    ],
  });
  const lose = (hurt) => { add('money', -loss, '被抢了'); S.lost += loss; add('mood', hurt ? -25 : -15); if (hurt) add('energy', -40); };
  if (i === 0) { lose(false); await ui.info('人没事就好', '你把现金给了他，他很快消失在巷子里。\n\n晚上尽量走有路灯的大路，或者和同学结伴。'); }
  else if (i === 1) {
    if (Math.random() < 0.3) { add('mood', 4); await ui.info('他被吓跑了', '你吼了一声，他愣了一下，转身跑了。\n\n这次是运气好。对方可能带着刀，下次别赌。'); }
    else { lose(true); await ui.info('没打过', '你被推倒在地，钱也没保住，膝盖还磕破了。\n\n遇到抢劫，给钱保命才是对的。'); }
  } else {
    const near = nearRoad(P.x, P.z, 14);
    if (Math.random() < (near ? 0.65 : 0.25)) { add('mood', -4); await ui.info('有人听见了', '街上有人朝这边喊了一声，他转身就跑。'); }
    else { lose(false); await ui.info('没人听见', '这里离大路太远了。他抢了钱就跑。\n\n晚上别抄近路走后巷和公园。'); }
  }
}
