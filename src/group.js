// 小组作业。状态只由房主改（单人时自己就是房主），别人发请求过去。
import { S, add, advance, seasonOf, dayInSeason } from './state.js';
import { ARCHETYPES, SECTIONS } from './data.js';
import { ui } from './ui.js';
import { hooks, mulberry32, hash, shuffle, esc } from './util.js';

const pickA = (a) => a[Math.floor(Math.random() * a.length)];
const active = (gp) => gp.members.filter((m) => !m.out);
const need = (gp) => Math.round(100 * active(gp).length / gp.members.length);
const say = (gp, who, text) => { gp.log.push({ who, text }); if (gp.log.length > 40) gp.log.shift(); };

// ---- 房主这边 ----
export function gpAssign(players) {
  const se = seasonOf(), rng = mulberry32(hash(S.seed, se, 900));
  const ai = shuffle(rng, ['reliable', 'freerider', 'ghost', 'tryhard']).slice(0, Math.max(0, 4 - players.length));
  const gp = {
    season: se, graded: false, reported: false, score: 0,
    sections: SECTIONS.map((name) => ({ name, prog: 0 })),
    members: [...players.map((p) => ({ id: p.id, name: p.name, ai: null, contrib: 0 })), ...ai.map((a) => ({ id: 'ai-' + a, name: ARCHETYPES[a].name, ai: a, contrib: 0, pinged: 0, promised: false }))],
    log: [],
  };
  say(gp, '', '教授发布了小组作业：一共三个部分，第 3 天晚上截止，组内互评会影响个人分。');
  for (const m of gp.members) {
    if (m.ai === 'reliable') say(gp, m.name, '大家好～我先把查资料那部分开个头');
    if (m.ai === 'freerider') say(gp, m.name, '我都行，你们定');
    if (m.ai === 'tryhard') { contribute(gp, m, 16); say(gp, m.name, '我建好共享文档了，目录和开头我写完了，大家今晚各自先填 500 字'); }
  }
  S.gp = gp; hooks.gpSync();
}

function contribute(gp, m, pts, secIdx) {
  const nd = need(gp);
  let sec = secIdx != null ? gp.sections[secIdx] : gp.sections.slice().sort((a, b) => a.prog - b.prog)[0];
  if (sec.prog >= nd) sec = gp.sections.slice().sort((a, b) => a.prog - b.prog)[0];
  const real = Math.max(0, Math.min(pts, nd - sec.prog));
  sec.prog += real; m.contrib += real;
  return { sec, real };
}

export function gpApply(a, fromId) {
  const gp = S.gp; if (!gp || gp.graded) return;
  const me = gp.members.find((m) => m.id === fromId); if (!me) return;
  if (a.t === 'work') {
    const { sec, real } = contribute(gp, me, a.pts, a.sec);
    say(gp, me.name, real > 0 ? `我把「${sec.name}」往前推了一截（+${real}）` : `「${sec.name}」已经写满了`);
  } else if (a.t === 'ping') {
    const t = gp.members[a.target]; if (!t) return;
    say(gp, me.name, `@${t.name} 你那部分进度怎么样了？`);
    if (t.ai === 'reliable') { contribute(gp, t, 6); say(gp, t.name, '在写了在写了，今晚发群里'); }
    else if (t.ai === 'freerider') { t.pinged++; if (t.pinged === 1 || Math.random() < 0.5) t.promised = true; say(gp, t.name, pickA(['哈哈哈马上', '在外面，晚点弄', '收到', '这周有三个 midterm，尽量'])); }
    else if (t.ai === 'ghost') say(gp, '', `${t.name} 未读`);
    else if (t.ai === 'tryhard') say(gp, t.name, '我的部分今晚就能写完。你们的呢？');
    else hooks.gpPinged(t.id, me.name);
  } else if (a.t === 'report') {
    const t = gp.members[a.target]; if (!t || gp.reported) return;
    gp.reported = true;
    say(gp, me.name, '（给教授发了邮件）');
    if (t.contrib < 15 && dayInSeason() >= 2) { t.out = true; say(gp, '', `教授回复：了解。${t.name} 的部分不计入你们组的要求，他的分数单独算。`); }
    else say(gp, '', '教授回复：小组内部的问题请先自行沟通。');
  }
  hooks.gpSync();
}

// 每天晚上：AI 队友干活（或者不干）；第 3 天晚上截止并打分
export function gpNight() {
  const gp = S.gp; if (!gp || gp.graded || gp.season !== seasonOf()) return;
  const due = dayInSeason() >= 3;
  for (const m of gp.members) {
    if (!m.ai || m.out) continue;
    if (m.ai === 'reliable') { contribute(gp, m, 28); say(gp, m.name, '今天的份写完了，放文档里了～'); }
    if (m.ai === 'freerider') {
      if (m.promised) { contribute(gp, m, 18); say(gp, m.name, '弄了一点，剩下的明天'); }
      if (due) { contribute(gp, m, 12); say(gp, m.name, '我来排版！'); }
    }
    if (m.ai === 'ghost' && due) { contribute(gp, m, 5); say(gp, m.name, 'sorry guys just saw this'); }
    if (m.ai === 'tryhard') {
      contribute(gp, m, 38); say(gp, m.name, '我这部分写完了，顺便把格式统一了');
      const humans = gp.members.filter((h) => !h.ai && h.contrib >= 10);
      if (humans.length && Math.random() < 0.35) {
        const h = pickA(humans); h.contrib -= 10; m.contrib += 10;
        say(gp, m.name, `@${h.name} 你那段逻辑不太顺，我帮你重写了`);
      }
    }
    m.pinged = 0; m.promised = false;
  }
  if (due) {
    const nd = need(gp), done = gp.sections.reduce((s, c) => s + Math.min(1, c.prog / nd), 0) / gp.sections.length;
    gp.score = done < 0.3 ? 30 : Math.round(45 + 55 * done);
    gp.graded = true;
    say(gp, '', `作业已提交，完成度 ${Math.round(done * 100)}%，小组得分 ${gp.score}。`);
  }
  hooks.gpSync();
}

// 个人分：小组分 × 贡献系数（队友互评）
export function gpPersonal(id) {
  const gp = S.gp; if (!gp || !gp.graded) return { score: 0, note: '没有参加小组作业' };
  const me = gp.members.find((m) => m.id === id); if (!me) return { score: 0, note: '没有参加小组作业' };
  const act = active(gp), fair = act.reduce((s, m) => s + m.contrib, 0) / act.length, r = fair ? me.contrib / fair : 0;
  if (r >= 1.3) return { score: Math.min(100, gp.score + 5), note: '你干得最多，互评拿了满分，加 5 分' };
  if (r >= 0.8) return { score: gp.score, note: '贡献正常，拿小组分' };
  if (r >= 0.4) return { score: Math.round(gp.score * 0.85), note: '贡献偏少，互评被扣了分' };
  return { score: Math.round(gp.score * 0.6), note: '队友在互评里写：这个人基本没出现过' };
}

// ---- 每个人自己的界面 ----
export async function gpOpen(where) {
  for (;;) {
    const gp = S.gp; if (!gp) return;
    const nd = need(gp), myId = hooks.myId();
    const bars = gp.sections.map((s) => `<div class="member"><span>${esc(s.name)}</span><span>${Math.min(s.prog, nd)}/${nd}</span></div><div class="bar"><i style="width:${Math.min(100, (s.prog / nd) * 100)}%"></i></div>`).join('');
    const mem = gp.members.map((m) => `<div class="member"><span>${esc(m.name)}${m.id === myId ? '（你）' : ''}${m.out ? '（已移出）' : ''}${gp.graded && m.ai ? ' · ' + ARCHETYPES[m.ai].tag : ''}</span><span>贡献 ${m.contrib}</span></div>`).join('');
    const log = `<div class="chat">${gp.log.slice(-7).map((l) => (l.who ? `<div class="msg ${l.who === S.name ? 'me' : ''}"><b>${esc(l.who)}</b>${esc(l.text)}</div>` : `<div class="msg sys">${esc(l.text)}</div>`)).join('')}</div>`;
    const canWork = where !== 'phone' && !gp.graded;
    const i = await ui.choose({
      title: '👥 小组群', html: bars + mem + log,
      text: gp.graded ? `已截止，小组得分 ${gp.score}。` : `截止：本学期第 3 天晚上（今天第 ${dayInSeason()} 天）。`,
      options: [
        { label: '写一小时', desc: where === 'phone' ? '需要电脑：回家，或者去图书馆' : `体力 -15${where === 'library' ? '，图书馆效率更高' : ''}`, disabled: !canWork },
        { label: '在群里 @ 人催进度', disabled: gp.graded },
        { label: '给教授发邮件举报摸鱼的队友', desc: gp.reported ? '已经举报过一次了' : dayInSeason() < 2 ? '第 2 天起才能举报，先在群里催一催' : '只能用一次。对方确实没干活才有用', disabled: gp.graded || gp.reported || dayInSeason() < 2 },
        { label: '关闭' },
      ],
    });
    if (i === 0) {
      if (S.energy < 15) { ui.toast('太累了，写不动', 'bad'); continue; }
      const s = await ui.choose({ title: '写哪部分', options: gp.sections.map((c) => ({ label: c.name, desc: `${Math.min(c.prog, nd)}/${nd}`, disabled: c.prog >= nd })) });
      if (s < 0) continue;
      add('energy', -15); advance(60);
      const pts = Math.round((where === 'library' ? 32 : 24) * (S.mood < 20 ? 0.6 : 1));
      hooks.gpSend({ t: 'work', sec: s, pts });
    } else if (i === 1 || i === 2) {
      const others = gp.members.map((m, k) => ({ m, k })).filter((o) => o.m.id !== myId && !o.m.out);
      const t = await ui.choose({ title: i === 1 ? '催谁' : '举报谁', options: others.map((o) => ({ label: o.m.name, desc: `贡献 ${o.m.contrib}` })) });
      if (t < 0) continue;
      hooks.gpSend({ t: i === 1 ? 'ping' : 'report', target: others[t].k });
    } else return;
    await new Promise((r) => setTimeout(r, S.mp ? 350 : 0));   // 联机时等房主把结果发回来
  }
}
