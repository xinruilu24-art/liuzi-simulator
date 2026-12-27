// 房间码联机：房主开房间，其他人用房间码连到房主（PeerJS，浏览器之间直连，不需要自己的服务器）
import { S, add } from './state.js';
import { W } from './world.js';
import { P } from './player.js';
import { makeCharacter, makeLabel } from './models.js';
import { ui } from './ui.js';
import { hooks, bus } from './util.js';
import { gpApply } from './group.js';

const PREFIX = 'liuzi-sim-v1-';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const net = {
  active: false, host: false, id: 'me', code: '', peer: null,
  conns: new Map(), hostConn: null, players: new Map(), sendT: 0, clockT: 0,
};

function addPlayer(p) {
  if (net.players.has(p.id) || p.id === net.id) return;
  const char = makeCharacter(p.look);
  const label = makeLabel(p.name, { size: 0.8 }); label.position.set(0, 2.75, 0); char.group.add(label);
  char.group.position.set(p.x ?? -80, 0, p.z ?? -87);
  W.scene.add(char.group);
  net.players.set(p.id, { id: p.id, name: p.name, look: p.look, x: p.x ?? -80, z: p.z ?? -87, tx: p.x ?? -80, tz: p.z ?? -87, ry: 0, sp: 0, rd: false, asleep: false, char, bubble: null });
}
function dropPlayer(id) {
  const p = net.players.get(id); if (!p) return;
  W.scene.remove(p.char.group); net.players.delete(id);
  ui.toast(`${p.name} 离开了房间`);
}
function bubble(p, text) {
  if (p.bubble) p.char.group.remove(p.bubble);
  const b = makeLabel(text.slice(0, 16), { size: 0.75, bg: '#ffffff' }); b.position.set(0, 3.6, 0);
  p.char.group.add(b); p.bubble = b;
  setTimeout(() => { if (p.bubble === b) { p.char.group.remove(b); p.bubble = null; } }, 4500);
}
const roster = () => [{ id: net.id, name: S.name, look: S.look, x: P.x, z: P.z }, ...[...net.players.values()].map((p) => ({ id: p.id, name: p.name, look: p.look, x: p.x, z: p.z }))];
export const allPlayers = () => [{ id: net.active ? net.id : 'me', name: S.name }, ...[...net.players.values()].map((p) => ({ id: p.id, name: p.name }))];

function broadcast(msg, except) { for (const [id, c] of net.conns) if (id !== except && c.open) c.send(msg); }
function toHost(msg) { if (net.hostConn && net.hostConn.open) net.hostConn.send(msg); }
const sendAll = (msg) => (net.host ? broadcast(msg) : toHost(msg));

// 所有人都要处理的消息（房主转发后，其他人收到的也是这些）
function handle(m) {
  const p = net.players.get(m.id);
  if (m.t === 'pos' && p) { p.tx = m.x; p.tz = m.z; p.ry = m.ry; p.rd = m.rd; p.asleep = m.sl; }
  else if (m.t === 'chat' && p) { ui.chat(p.name, m.text); bubble(p, m.text); }
  else if (m.t === 'meal' && p && Math.hypot(m.x - P.x, m.z - P.z) < 14) {
    if (m.q === 3) { add('mood', -3, `${p.name} 做的${m.name}实在咽不下去`); }
    else { add('energy', 25 * [1, 1, 0.7][m.q], `蹭了 ${p.name} 做的${m.name}`); add('mood', 6); }
  }
  else if (m.t === 'pay' && m.to === net.id) add('money', m.amt, `${m.from} 转给你`);
  else if (m.t === 'pinged' && m.to === net.id) ui.toast(`${m.by} 在小组群里 @ 了你：你的部分呢？`, 'bad');
}

export function hostRoom() {
  return new Promise((resolve, reject) => {
    const tryOpen = (n) => {
      const code = Array.from({ length: 5 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
      const peer = new window.Peer(PREFIX + code);
      peer.on('open', () => {
        Object.assign(net, { active: true, host: true, id: 'host', code, peer });
        peer.on('connection', (conn) => {
          conn.on('data', (m) => onHostData(conn, m));
          conn.on('close', () => { net.conns.delete(conn.peer); dropPlayer(conn.peer); broadcast({ t: 'leave', id: conn.peer }); });
        });
        resolve(code);
      });
      peer.on('error', (e) => {
        if (e.type === 'unavailable-id' && n < 4) { peer.destroy(); tryOpen(n + 1); }
        else if (!net.active) reject(e);
      });
    };
    tryOpen(0);
  });
}
function onHostData(conn, m) {
  const id = conn.peer;
  if (m.t === 'hello') {
    if (net.conns.size >= 3) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 300); return; }
    net.conns.set(id, conn);
    const np = { id, name: String(m.name || '留子').slice(0, 10), look: m.look, x: -80 + net.conns.size * 2, z: -87 };
    conn.send({ t: 'welcome', id, seed: S.seed, day: S.day, minutes: S.minutes, players: roster(), gp: S.gp });
    addPlayer(np);
    broadcast({ t: 'join', p: np }, id);
    ui.toast(`${np.name} 加入了房间`, 'good');
    if (S.gp && !S.gp.graded && !S.gp.members.some((x) => x.id === id) && S.gp.members.filter((x) => !x.ai).length < 4) {
      S.gp.members.push({ id, name: np.name, ai: null, contrib: 0 }); hooks.gpSync();
    }
    return;
  }
  if (!net.conns.has(id)) return;
  m.id = id;
  if (m.t === 'gp') { gpApply(m.a, id); return; }
  if (m.t === 'pos' || m.t === 'chat' || m.t === 'meal' || m.t === 'pay' || m.t === 'pinged') { handle(m); broadcast(m, id); }
  if (m.t === 'pos') checkAsleep();
}
function checkAsleep() {
  if (!net.host) return;
  if (S.asleep && [...net.players.values()].every((p) => p.asleep)) bus.emit('allAsleep');
}

export function joinRoom(code, me) {
  return new Promise((resolve, reject) => {
    const peer = new window.Peer();
    const timer = setTimeout(() => { peer.destroy(); reject(new Error('timeout')); }, 15000);
    peer.on('error', (e) => { if (!net.active) { clearTimeout(timer); reject(e); } });
    peer.on('open', () => {
      const conn = peer.connect(PREFIX + code.toUpperCase(), { reliable: true });
      conn.on('open', () => conn.send({ t: 'hello', name: me.name, look: me.look }));
      conn.on('data', (m) => {
        if (m.t === 'full') { clearTimeout(timer); peer.destroy(); reject(new Error('full')); }
        else if (m.t === 'welcome') {
          clearTimeout(timer);
          Object.assign(net, { active: true, host: false, id: m.id, code: code.toUpperCase(), peer, hostConn: conn });
          resolve(m);
          for (const p of m.players) addPlayer(p);
        }
        else if (m.t === 'join') { addPlayer(m.p); ui.toast(`${m.p.name} 加入了房间`, 'good'); }
        else if (m.t === 'leave') dropPlayer(m.id);
        else if (m.t === 'clock') bus.emit('clock', m);
        else if (m.t === 'gp') { const had = S.gp && S.gp.season === m.gp?.season; S.gp = m.gp; if (!had && m.gp) ui.toast('小组作业发布了：打开手机看小组群', 'good'); }
        else if (m.t === 'dayend') bus.emit('dayend');
        else handle(m);
      });
      conn.on('close', () => {
        if (!net.active) return;
        ui.toast('和房主的连接断了，接下来变成单人模式', 'bad');
        for (const id of [...net.players.keys()]) dropPlayer(id);
        net.active = false; net.hostConn = null; S.mp = false;
        document.getElementById('help-mp').style.display = 'none';
      });
    });
  });
}

export function netUpdate(dt) {
  for (const p of net.players.values()) {
    const k = 1 - Math.exp(-dt * 12), ox = p.x, oz = p.z;
    p.x += (p.tx - p.x) * k; p.z += (p.tz - p.z) * k;
    const g = p.char.group;
    g.position.set(p.x, 0, p.z); g.rotation.y = p.ry; g.visible = !p.rd;
    p.char.animate(dt, Math.hypot(p.x - ox, p.z - oz) / Math.max(dt, 1e-3));
  }
  if (!net.active) return;
  net.sendT -= dt;
  if (net.sendT <= 0) {
    net.sendT = 0.1;
    sendAll({ t: 'pos', id: net.id, x: +P.x.toFixed(2), z: +P.z.toFixed(2), ry: +P.ry.toFixed(2), rd: P.riding != null, sl: !!S.asleep });
  }
  if (net.host) {
    net.clockT -= dt;
    if (net.clockT <= 0) { net.clockT = 1; broadcast({ t: 'clock', day: S.day, minutes: S.minutes }); checkAsleep(); }
  }
}

export function sendChat(text) {
  ui.chat(S.name, text);
  sendAll({ t: 'chat', id: net.id, text });
}
export function nearestPlayer(max) {
  let best = null;
  for (const p of net.players.values()) { const d = Math.hypot(p.x - P.x, p.z - P.z); if (d < max && (!best || d < best.d)) best = { p, d }; }
  return best && best.p;
}
export function pay(p, amt) {
  if (S.money < amt) { ui.toast('余额不足', 'bad'); return; }
  add('money', -amt, `转给 ${p.name}`);
  sendAll({ t: 'pay', id: net.id, to: p.id, amt, from: S.name });
}
export const broadcastDayEnd = () => broadcast({ t: 'dayend' });

hooks.myId = () => (net.active ? net.id : 'me');
hooks.friendNear = () => !!nearestPlayer(10);
hooks.friendsNear = (r) => [...net.players.values()].filter((p) => Math.hypot(p.x - P.x, p.z - P.z) < r).length;
hooks.gpSend = (a) => (net.active && !net.host ? toHost({ t: 'gp', a }) : gpApply(a, hooks.myId()));
hooks.gpSync = () => { if (net.active && net.host) broadcast({ t: 'gp', gp: S.gp }); };
hooks.gpPinged = (id, by) => {
  if (!net.active || !net.host) return;
  if (id === net.id) ui.toast(`${by} 在小组群里 @ 了你：你的部分呢？`, 'bad'); else broadcast({ t: 'pinged', to: id, by });
};
hooks.shareMeal = (name, q) => { if (net.active) sendAll({ t: 'meal', id: net.id, name, q, x: P.x, z: P.z }); };
