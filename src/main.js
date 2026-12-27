import { initWorld, W, updateWorld, setSeason } from './world.js';
import { S, newGame, seasonOf, dayInSeason, isExamDay, dayInfo, add, advance, save, loadSave, hasSave, clearSave, gradeSeason, gpa, SEASONS, DPS, TOTAL_DAYS, RENT, DAY_START, CLOCK_SPEED } from './state.js';
import { initPlayer, spawnPlayer, placePlayer, updatePlayer, P } from './player.js';
import { initTransit, updateTransit, tramHint, tramInteract, ridingInfo, tramPositions, useSubway } from './transit.js';
import { initNpcs, updateNpcs, setNpcSeason, resetThreats, debugThreat } from './npc.js';
import { ui } from './ui.js';
import { goClass, goLibrary, goCafe, goGrocery, goMall, goHome, seasonalSpot, openPhone } from './acts.js';
import { gpAssign, gpNight, gpPersonal } from './group.js';
import { net, hostRoom, joinRoom, netUpdate, sendChat, nearestPlayer, pay, allPlayers, broadcastDayEnd } from './net.js';
import { MAP } from './mapdata.js';
import { SHIRTS, HAIRS, ENDINGS } from './data.js';
import { bus, hooks, fmtMoney, sleep } from './util.js';

const $ = (id) => document.getElementById(id);
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
let finishing = false, sleepOpen = false, passing = false, coldT = 0, coldTip = false, lateTip = false;

// ---------- 主菜单 ----------
const look = { shirt: SHIRTS[0], hair: HAIRS[0] };
function swatches(el, colors, key) {
  el.innerHTML = colors.map((c, i) => `<i data-i="${i}" style="background:${hex(c)}" class="${i ? '' : 'on'}"></i>`).join('');
  el.querySelectorAll('i').forEach((s) => s.addEventListener('click', () => {
    el.querySelectorAll('i').forEach((x) => x.classList.remove('on')); s.classList.add('on');
    look[key] = colors[Number(s.dataset.i)];
  }));
}
const msg = (t) => { $('menu-msg').textContent = t; };
function setupMenu() {
  swatches($('pick-shirt'), SHIRTS, 'shirt'); swatches($('pick-hair'), HAIRS, 'hair');
  if (!hasSave()) $('btn-continue').classList.add('hidden');
  $('btn-single').addEventListener('click', () => start('single'));
  $('btn-continue').addEventListener('click', () => start('continue'));
  $('btn-host').addEventListener('click', async () => {
    msg('正在创建房间…');
    try { await hostRoom(); start('host'); } catch { msg('创建失败：连不上联机服务器，检查一下网络'); }
  });
  $('btn-join').addEventListener('click', async () => {
    const code = $('in-code').value.trim();
    if (code.length !== 5) { msg('房间码是 5 个字母'); return; }
    msg('正在加入…');
    try { const w = await joinRoom(code, { name: playerName(), look: { ...look } }); start('join', w); }
    catch (e) { msg(e.message === 'full' ? '房间满了（最多 4 人）' : '加入失败：检查房间码，或者房主还没开好房间'); }
  });
  $('btn-phone').addEventListener('click', () => { if (!ui.open && !finishing) openPhone(); });
  const ci = $('chatinput');
  ci.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === 'Escape') {
      const t = ci.value.trim();
      if (e.key === 'Enter' && t) sendChat(t);
      ci.classList.add('hidden'); ci.blur(); P.typing = false;
    }
  });
  ci.addEventListener('keyup', (e) => e.stopPropagation());
}
const playerName = () => ($('in-name').value.trim() || '留子').slice(0, 10);

async function start(kind, w) {
  if (kind === 'continue') { if (!loadSave()) { msg('存档读不出来'); return; } }
  else newGame({ name: playerName(), look: { ...look }, seed: w ? w.seed : Math.floor(Math.random() * 1e9) });
  if (kind === 'host' || kind === 'join') S.mp = true;
  if (w) { S.day = w.day; S.minutes = w.minutes; S.gp = w.gp; }
  spawnPlayer(S.look);
  $('menu').classList.add('hidden'); $('hud').classList.remove('hidden');
  $('help-mp').style.display = S.mp ? '' : 'none';
  if (S.mp) $('help-mp').textContent = ` · 回车聊天 · F 给身边的人转 $10 · 房间码 ${net.code}`;
  beginDay(true);
  if (kind !== 'continue' && S.day === 1) {
    await ui.info('欢迎来到多伦多',
      `你是刚落地的留学生，住在布鲁尔街的公寓。\n\n今天 9:00 有第一节课，教学楼在学院街，小地图上的 🎓。\n走路、坐街车、坐地铁都能到。\n\n按 Tab 打开手机，里面有今日安排和玩法说明。${S.mp ? `\n\n房间码：${net.code}（发给朋友，最多 4 人）` : ''}`, '出发');
  }
}

// ---------- 一天的开始和结束 ----------
function beginDay(first) {
  S.flags = {}; S.asleep = false;
  const se = seasonOf(), info = dayInfo();
  setSeason(se, info.weather); setNpcSeason();
  P.char.setOutfit({ winter: se === 1, coat: S.hasCoat });
  placePlayer(MAP.spawn.x + (Math.random() - 0.5) * 4, MAP.spawn.z);
  resetThreats(); coldTip = false; lateTip = false;
  if (!first && S.lateNight && !S.mp) { S.minutes = 500; ui.toast('昨晚睡太晚，闹钟没叫醒你，已经 8:20 了！', 'bad'); }
  S.lateNight = false;
  const tr = { normal: '正常', delay: '晚点', down: '停运', crowded: '很挤' };
  ui.toast(`早上好。${info.weatherName} ${info.temp}°C，街车${tr[info.streetcar]}，地铁${tr[info.subway]}`);
  save();
}

async function finishDay(reason) {
  if (finishing) return;
  finishing = true;
  const day = S.day, se = seasonOf(day), d = dayInSeason(day), lines = [];
  if (!S.flags.classDone) {
    if (d === DPS) { S.exam[se] = 0; lines.push('❌ 今天缺考，考试记 0 分。'); }
    else { S.att[day] = 'absent'; lines.push('❌ 今天没去上课，记缺勤。'); }
  } else if (d === DPS) lines.push(`📝 考试成绩 ${S.exam[se]} 分。`);
  else lines.push({ ontime: '✅ 准时上课。', late: '⚠️ 上课迟到。', absent: '❌ 到教室时点名已经结束，记缺勤。' }[S.att[day]]);
  if (!S.mp) gpNight();
  const gp = S.gp && S.gp.season === se ? S.gp : null;
  if (d === 3) {
    const r = gpPersonal(hooks.myId()); S.proj[se] = r.score;
    lines.push(gp ? `👥 小组作业交了：小组 ${gp.score} 分，你的个人分 ${r.score}。${r.note}。` : '👥 你没有参加小组作业，记 0 分。');
  } else if (d < 3 && gp) {
    const nd = Math.round(100 * gp.members.filter((m) => !m.out).length / gp.members.length);
    lines.push(`👥 小组作业完成度 ${Math.round(gp.sections.reduce((s, c) => s + Math.min(1, c.prog / nd), 0) / 3 * 100)}%，${3 - d} 天后截止。`);
  }
  if (reason === 'midnight') lines.push('🌙 熬到半夜才回家，明天会很困。');
  let report = null;
  if (d === DPS) {
    const r = gradeSeason(se); S.results.push(r);
    report = `${SEASONS[se].name}季学期总评：${r.letter}（${Math.round(r.total)} 分）\n\n出勤 ${Math.round(r.att)}（占 10%）\n平时 ${Math.round(r.part)}（占 15%）\n小组作业 ${Math.round(r.proj)}（占 30%）\n考试 ${Math.round(r.exam)}（占 45%）\n\n累计 GPA：${gpa().toFixed(2)}`;
    S.knowledge = Math.round(S.knowledge * 0.3);
  }
  const expelled = S.misconduct >= 2, broke = S.money < -600, last = day >= TOTAL_DAYS;
  let rentNote = '';
  if (!expelled && !broke && !last) {
    S.energy = reason === 'sleep' ? (S.minutes > 1410 ? 85 : 100) : 60;
    S.lateNight = reason !== 'sleep';
    S.day++; S.minutes = DAY_START;
    if (dayInSeason() === 1) {
      S.money -= RENT;
      rentNote = `交了房租 ${fmtMoney(RENT)}，还剩 ${fmtMoney(S.money)}。${S.money < 0 ? '\n余额是负的，房东发来了催租短信。欠到 $600 以上会被赶出去。' : ''}`;
      if (S.money < 0) S.mood = Math.max(0, S.mood - 10);
    }
    beginDay(false);
  }
  while (ui.open) await sleep(200);
  await ui.info(`第 ${day} 天结束`, lines.join('\n'), '继续');
  if (report) await ui.info('📊 学期成绩单', report, '继续');
  if (expelled) return ending('被开除', '第二次学术不端。学校的决定信只有一页纸。\n你订了回国的机票。');
  if (broke) return ending('破产回国', '房租欠得太多，房东换了锁。\n你拖着两个箱子去了机场。');
  if (last) { const g = gpa(), e = ENDINGS.find((x) => g >= x.min); return ending(e.title, e.text); }
  if (rentNote) {
    const tips = ['', '冬天到了：没有羽绒服会一直掉体力和心情，跑步踩到冰会滑倒，街车和地铁更容易出问题。', '春天到了：公园的樱花开了。大鹅也回来了，别靠太近。', '夏天到了：湖边有冰淇淋车。天黑得晚，但大鹅还在。'];
    await ui.info(`${SEASONS[seasonOf()].icon} ${SEASONS[seasonOf()].name}季学期开始`, `${rentNote}\n\n新的小组作业今天下课后发布。\n${tips[seasonOf()]}`, '知道了');
  }
  finishing = false;
}

async function ending(title, text) {
  clearSave();
  const g = gpa();
  await ui.info(`结局：${title}`, `${text}\n\n累计 GPA ${g == null ? '—' : g.toFixed(2)} · 存款 ${fmtMoney(S.money)} · 被偷被抢一共损失 ${fmtMoney(S.lost)}`, '回到主菜单');
  location.reload();
}

function endDayAll(reason) {
  if (S.mp) { gpNight(); broadcastDayEnd(); }
  finishDay(reason);
}

bus.on('sleep', async () => {
  if (!S.mp) { finishDay('sleep'); return; }
  S.asleep = true; sleepOpen = true;
  const i = await ui.choose({ title: '😴 睡着了', text: '等房间里所有人都睡了，就到第二天。', options: [{ label: '起床' }], closable: false });
  sleepOpen = false;
  if (i === 0) S.asleep = false;
});
bus.on('allAsleep', () => { if (finishing) return; if (sleepOpen) ui.cancel(); endDayAll('sleep'); });
bus.on('dayend', () => { if (sleepOpen) ui.cancel(); finishDay(S.asleep ? 'sleep' : 'midnight'); });
bus.on('clock', (m) => {
  if (m.day === S.day) { if (Math.abs(m.minutes - S.minutes) > 1) S.minutes = m.minutes; }
  else if (m.day > S.day && !finishing) finishDay('midnight');
});
bus.on('outfit', () => P.char.setOutfit({ winter: seasonOf() === 1, coat: S.hasCoat }));
bus.on('classDone', () => {
  if (S.day === 1) ui.toast('提示：街上被人尾随时，回头盯住他，他就不敢下手');
});

// ---------- 互动 ----------
const POI_ACT = { home: goHome, hall: goClass, library: goLibrary, cafe: goCafe, grocery: goGrocery, mall: goMall };
function currentTarget() {
  if (P.riding != null) { const h = tramHint(); return h ? { hint: h, act: tramInteract } : null; }
  const se = seasonOf();
  for (const p of MAP.pois) {
    if (p.season != null && p.season !== se) continue;
    if (Math.hypot(p.x - P.x, p.z - P.z) < p.r) return { hint: p.hint, act: () => (POI_ACT[p.id] ? POI_ACT[p.id]() : seasonalSpot(p.id)) };
  }
  for (const s of MAP.stations) if (Math.hypot(s.tx - P.x, s.tz - P.z) < 3.2) return { hint: `进${s.name}`, act: () => useSubway(s) };
  const th = tramHint();
  return th ? { hint: th, act: tramInteract } : null;
}
window.addEventListener('keydown', (e) => {
  if (S.mode !== 'play' || P.typing || ui.open || finishing || e.repeat) return;
  if (e.code === 'KeyE') { const t = currentTarget(); if (t) t.act(); }
  else if (e.code === 'Tab') openPhone();
  else if (e.code === 'Enter' && S.mp) { const ci = $('chatinput'); ci.value = ''; ci.classList.remove('hidden'); P.typing = true; setTimeout(() => ci.focus(), 0); }
  else if (e.code === 'KeyF' && S.mp) { const p = nearestPlayer(6); if (p) pay(p, 10); else ui.toast('身边没有人'); }
});

function goalText() {
  const t = S.minutes, what = isExamDay() ? '期末考试' : '上课';
  let main, sub = '';
  if (!S.flags.classDone) {
    const left = Math.ceil(540 - t);
    main = `📍 9:00 ${what} · 教学楼`;
    sub = left > 0 ? `还有 ${left} 分钟` : t <= 550 ? '正在点名，快！' : t <= 580 ? '已经迟到了' : t <= 630 ? '点名结束了，还能进去' : '已经下课了';
  } else if (S.gp && !S.gp.graded) {
    const nd = Math.round(100 * S.gp.members.filter((m) => !m.out).length / S.gp.members.length);
    main = '👥 小组作业：第 3 天晚上截止';
    sub = `完成度 ${Math.round(S.gp.sections.reduce((s, c) => s + Math.min(1, c.prog / nd), 0) / 3 * 100)}% · 今天是第 ${dayInSeason()} 天`;
  } else { main = '自由活动'; sub = '24:00 前回家睡觉'; }
  const ride = ridingInfo();
  if (ride) sub = ride;
  else if (t > 1350) sub = '🌙 快半夜了，回家睡觉';
  return `${main}<small>${sub}</small>`;
}

// ---------- 主循环 ----------
let last = performance.now(), time = 0, hudT = 0, target = null;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  frame(dt);
  W.renderer.render(W.scene, W.camera);
  requestAnimationFrame(loop);
}
function frame(dt) {
  time += dt;
  if (S.mode === 'play') {
    if (!S.paused) S.minutes += dt * CLOCK_SPEED;
    if (S.mp && !net.host) S.minutes = Math.min(S.minutes, 1439.9);
    else if (!finishing) {
      if (dayInSeason() === 1 && S.minutes >= 630 && (!S.gp || S.gp.season !== seasonOf())) {
        gpAssign(allPlayers()); ui.toast('小组作业发布了：打开手机看小组群', 'good');
      }
      if (S.minutes >= 1440) endDayAll('midnight');
    }
    updatePlayer(dt);
    updateTransit(dt);
    if (!S.paused) updateNpcs(dt);
    netUpdate(dt);
    updateWorld(dt, P.cam, S.minutes, time);

    // 冬天没穿羽绒服
    if (seasonOf() === 1 && !S.hasCoat && P.riding == null && !ui.open) {
      coldT += dt;
      if (coldT > 8) {
        coldT = 0; S.energy = Math.max(0, S.energy - 2); S.mood = Math.max(0, S.mood - 1);
        if (!coldTip) { coldTip = true; ui.toast('没穿羽绒服，冻得直哆嗦。去商场买一件吧', 'bad'); }
      }
    }
    if (S.minutes > 1350 && !lateTip) { lateTip = true; ui.toast('22:30 了，该回家睡觉了'); }
    if (S.energy <= 0 && !ui.open && !finishing && !passing) {
      passing = true;
      ui.info('晕倒了', '体力耗尽，你倒在了路边。\n好心人把你送回了家，你睡了两个小时。').then(() => {
        advance(120); S.energy = 35; add('mood', -10); placePlayer(MAP.spawn.x, MAP.spawn.z); passing = false;
      });
    }
    hudT -= dt;
    if (hudT <= 0) {
      hudT = 0.15;
      target = ui.open || finishing ? null : currentTarget();
      ui.hint(target ? target.hint : null);
      ui.updateHud(goalText());
      ui.drawMinimap(P, [...net.players.values()], tramPositions);
    }
  } else {
    // 主菜单背景：镜头在城里慢慢转
    const a = time * 0.05, cx = 10 + Math.sin(a) * 70, cz = -20 + Math.cos(a * 1.3) * 30;
    W.camera.position.set(cx, 52, cz + 40); W.camera.lookAt(cx, 0, cz);
    updateTransit(dt); updateNpcs(dt);
    updateWorld(dt, { x: cx, z: cz }, 840, time);
  }
}

initWorld($('game'));
initPlayer();
initTransit();
initNpcs();
setupMenu();
requestAnimationFrame(loop);
// 调试用：step(秒) 不等浏览器刷新，直接把游戏往前推
window.liuzi = { S, P, W, net, finishDay, setSeason, debugThreat, placePlayer, ui, step: (sec) => { for (let i = 0; i < sec * 30; i++) frame(1 / 30); } };
