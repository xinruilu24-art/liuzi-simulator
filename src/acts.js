import { S, add, advance, seasonOf, isExamDay, classQuestions, examQuestions, question, gpa, gradeSeason, dayInfo, RENT, SEASONS, DPS, dayInSeason } from './state.js';
import { ui } from './ui.js';
import { ITEMS, RECIPES } from './data.js';
import { shuffle, mulberry32, hash, fmtMoney, esc, hooks, bus, clamp } from './util.js';
import { gpOpen } from './group.js';

const know = (id) => { if (!S.known.includes(id)) S.known.push(id); };

// ---------- 限时答题 ----------
function askQuestion(id, sec, { remove = 0, head = '', peek = false } = {}) {
  return ui.custom((box, done, setKeys) => {
    const q = question(id), order = shuffle(Math.random, [0, 1, 2, 3]);
    const removed = new Set(order.filter((i) => i !== 0).slice(0, remove));
    box.innerHTML = `<h2>${esc(head)}</h2><p><b>${esc(q.q)}</b></p><div class="bar time"><i id="qbar" style="width:100%"></i></div>
      <div class="opts">${order.map((oi, n) => `<button data-o="${oi}" ${removed.has(oi) ? 'disabled' : ''}><span class="k">${n + 1}</span><span>${removed.has(oi) ? `<s>${esc(q.a[oi])}</s>（已排除）` : esc(q.a[oi])}</span></button>`).join('')}</div>
      ${peek ? '<div class="opts"><button id="peek"><span class="k">👀</span><span>偷看邻座的答案<small>可能被监考抓到，抓到记 0 分</small></span></button></div>' : ''}<p id="qmsg"></p>`;
    const btns = [...box.querySelectorAll('button[data-o]')], msg = box.querySelector('#qmsg'), t0 = performance.now();
    let over = false;
    const finish = (res, text) => {
      if (over) return; over = true;
      btns.forEach((b) => { b.disabled = true; if (b.dataset.o === '0') b.style.background = '#a5e08a'; });
      msg.textContent = text;
      setTimeout(() => done(res), 1100);
    };
    btns.forEach((b) => b.addEventListener('click', () => {
      const ok = b.dataset.o === '0';
      if (!ok) b.style.background = '#f2a59a';
      finish({ correct: ok }, ok ? '答对了。' : `答错了，正确答案：${q.a[0]}`);
    }));
    if (peek) box.querySelector('#peek').addEventListener('click', (e) => {
      e.currentTarget.disabled = true;
      if (Math.random() < 0.25) { finish({ correct: false, caught: true }, '监考老师正站在你身后。'); return; }
      const guess = Math.random() < 0.75 ? 0 : order.find((i) => i !== 0);
      msg.textContent = `邻座选的是：${q.a[guess]}`;
    });
    setKeys((e) => { const b = btns[Number(e.key) - 1]; if (b && !b.disabled) b.click(); });
    const tick = () => {
      if (over || !box.isConnected) return;
      const left = 1 - (performance.now() - t0) / (sec * 1000), bar = box.querySelector('#qbar');
      if (bar) bar.style.width = Math.max(0, left) * 100 + '%';
      if (left <= 0) finish({ correct: false, timeout: true }, `时间到，正确答案：${q.a[0]}`); else requestAnimationFrame(tick);
    };
    tick();
  });
}

// ---------- 上课 ----------
export async function goClass() {
  if (isExamDay()) return goExam();
  if (S.flags.classDone) { ui.toast('今天的课已经上完了'); return; }
  const t = S.minutes;
  if (t < 510) { ui.toast('教室 8:30 才开门'); return; }
  if (t > 630) { S.att[S.day] = 'absent'; S.flags.classDone = true; ui.toast('已经下课了，今天记缺勤', 'bad'); bus.emit('classDone'); return; }
  const status = t <= 550 ? 'ontime' : t <= 580 ? 'late' : 'absent';
  S.att[S.day] = status;
  if (!S.mp && S.minutes < 540) S.minutes = 540;
  const text = { ontime: '你准时坐进了教室，点名的时候答了"到"。', late: '你推门进去，全班回头看你。点名已经过了，记迟到。', absent: '点名早就结束了，今天记缺勤。后半节课还能听。' }[status];
  const mode = await ui.choose({
    title: '🎓 上课', text, closable: false,
    options: [
      { label: '认真听讲', desc: '体力 -12。教授会提问两次，答对涨学业和平时分，这些题考试会考' },
      { label: '后排刷手机', desc: '心情 +8。有可能被点名' },
      { label: '趴桌补觉', desc: '体力 +25。有可能被教授抓到' },
    ],
  });
  const se = seasonOf(), qz = (S.quiz[se] ||= { right: 0, total: 0 }), qs = classQuestions();
  if (mode === 0) {
    add('energy', -12);
    for (const q of qs) {
      const r = await askQuestion(q, 10, { head: '教授提问' });
      know(q); qz.total++;
      if (r.correct) { qz.right++; add('knowledge', 8, '答对了'); } else add('knowledge', 3, '记下了正确答案');
    }
  } else if (mode === 1) {
    add('mood', 8); add('knowledge', 2);
    if (Math.random() < 0.3) {
      await ui.info('被点名了', '教授："后排那位同学，你来回答一下。"', '站起来');
      const r = await askQuestion(qs[0], 6, { head: '被点名' });
      know(qs[0]); qz.total++;
      if (r.correct) { qz.right++; ui.toast('蒙对了，教授点了点头', 'good'); } else add('mood', -8, '全班都在看你');
    }
  } else {
    add('energy', 25, '睡了一节课');
    if (Math.random() < 0.35) { qz.total++; await ui.info('被抓到睡觉', '教授敲了敲你的桌子，周围的人都在憋笑。'); add('mood', -8); }
  }
  S.flags.classDone = true;
  if (!S.mp) S.minutes = Math.max(S.minutes, 630);
  ui.toast('下课了');
  bus.emit('classDone');
}

// ---------- 考试 ----------
export async function goExam() {
  if (S.flags.classDone) { ui.toast('考试已经结束了'); return; }
  const t = S.minutes, se = seasonOf();
  if (t < 510) { ui.toast('考场 8:30 才开门'); return; }
  if (t > 600) {
    S.exam[se] = 0; S.flags.classDone = true;
    await ui.info('错过考试', '考场已经锁门了，这门考试记 0 分。');
    bus.emit('classDone'); return;
  }
  const late = t > 550, rm = S.knowledge >= 80 ? 2 : S.knowledge >= 50 ? 1 : 0;
  if (!S.mp && S.minutes < 540) S.minutes = 540;
  await ui.info('📝 期末考试', `一共 6 题。上课讲过的、在图书馆复习过的题会出现在卷子上。\n学业越高，能排除的错误选项越多（你现在能排除 ${rm} 个）。${late ? '\n\n你迟到了，每题的时间减半。' : ''}`, '开始答题');
  let right = 0, caught = false;
  const qs = examQuestions();
  for (let i = 0; i < qs.length; i++) {
    const r = await askQuestion(qs[i], late ? 7 : 13, { remove: rm, head: `考试 第 ${i + 1}/${qs.length} 题`, peek: true });
    if (r.caught) { caught = true; break; }
    if (r.correct) right++;
  }
  let score = Math.round((right / qs.length) * 100);
  if (caught) {
    score = 0; S.misconduct++; add('mood', -20);
    await ui.info('学术不端', `监考老师收走了你的卷子。\n这门考试记 0 分，并记入学术诚信档案（第 ${S.misconduct} 次，两次会被开除）。`);
  } else await ui.info('交卷', `答对 ${right}/${qs.length}，考试成绩 ${score} 分。`);
  S.exam[se] = score; S.flags.classDone = true;
  if (!S.mp) S.minutes = Math.max(S.minutes, 660);
  bus.emit('classDone');
}

// ---------- 图书馆 ----------
export async function goLibrary() {
  for (;;) {
    if (S.minutes >= 1320) { ui.toast('图书馆 22:00 关门'); return; }
    const i = await ui.choose({
      title: '📚 图书馆', text: `学业 ${Math.round(S.knowledge)}/100。自习能提前看到这学期会考的题。`,
      options: [
        { label: '自习一小时', desc: '体力 -18，学业 +15，复习两道考点' },
        { label: '写小组作业', desc: S.gp && !S.gp.graded ? '用图书馆的电脑，效率更高' : '现在没有小组作业', disabled: !S.gp || S.gp.graded },
        { label: '离开' },
      ],
    });
    if (i === 0) await study(); else if (i === 1) await gpOpen('library'); else return;
  }
}
async function study() {
  if (S.energy < 18) { ui.toast('太累了，看不进去', 'bad'); return; }
  add('energy', -18); advance(60);
  if (S.mood < 20) add('knowledge', 8, '心情太差，效率减半'); else add('knowledge', 15, '自习');
  const cards = examQuestions().filter((q) => !S.known.includes(q)).slice(0, 2);
  if (cards.length) {
    cards.forEach(know);
    await ui.info('📖 复习笔记', cards.map((c) => `${question(c).q}\n→ ${question(c).a[0]}`).join('\n\n'), '记住了');
  } else await ui.info('📖 复习', '这学期的考点你都看过一遍了。再学也只是涨学业值。');
  if (S.hasLaptop && Math.random() < 0.3) await bathroomEvent();
}
async function bathroomEvent() {
  const i = await ui.choose({
    title: '🚻 想去洗手间', closable: false, text: '你的电脑和书包还摊在桌上。',
    options: [
      { label: '把电脑收进书包带走', desc: '安全，但回来座位可能没了' },
      { label: '请旁边的同学帮忙看一下', desc: '大概率没事' },
      { label: '就去两分钟，直接走', desc: '省事，风险最大' },
    ],
  });
  if (i === 0) { ui.toast('回来座位被占了，换了个角落'); return; }
  if (Math.random() < [0, 0.12, 0.45][i]) {
    S.hasLaptop = false; add('mood', -30, '电脑被偷了');
    await ui.info('电脑不见了', '桌上只剩一根充电线。\n\n没有电脑，在家就写不了小组作业了（图书馆的公用电脑还能用）。商场能买到二手的。');
  } else ui.toast(i === 1 ? '同学帮你看着，东西都在' : '回来东西还在，这次运气不错', 'good');
}

// ---------- 咖啡店、超市、商场 ----------
export async function goCafe() {
  const i = await ui.choose({
    title: '☕ 枫糖咖啡', text: '店里放着爵士乐，一半的人在赶 due。',
    options: [
      { label: '美式 $4.5', desc: '体力 +15', disabled: S.money < 4.5 },
      { label: '枫糖拿铁 $7', desc: '体力 +22，心情 +5', disabled: S.money < 7 },
      { label: '离开' },
    ],
  });
  if (i === 0) { add('money', -4.5, '美式'); add('energy', 15); advance(10); }
  if (i === 1) { add('money', -7, '枫糖拿铁'); add('energy', 22); add('mood', 5); advance(10); }
}
export async function goGrocery() {
  const keys = Object.keys(ITEMS);
  for (;;) {
    const i = await ui.choose({
      title: '🛒 唐人超市',
      text: '菜谱：' + RECIPES.map((r) => `${r.name}＝${Object.entries(r.need).map(([k, n]) => ITEMS[k].name + '×' + n).join('＋')}`).join('；') + `\n你有 ${fmtMoney(S.money)}`,
      options: [...keys.map((k) => ({ label: `${ITEMS[k].name} $${ITEMS[k].price}`, desc: `已有 ${S.inv[k] || 0}`, disabled: S.money < ITEMS[k].price })), { label: '结账离开' }],
    });
    if (i < 0 || i >= keys.length) return;
    const k = keys[i]; S.inv[k] = (S.inv[k] || 0) + 1; S.money -= ITEMS[k].price;
  }
}
export async function goMall() {
  for (;;) {
    const se = seasonOf();
    const i = await ui.choose({
      title: '🛍 市中心商场', text: `你有 ${fmtMoney(S.money)}`,
      options: [
        { label: '羽绒服 $280', desc: S.hasCoat ? '已经有了' : '冬天不穿会一直掉体力和心情', disabled: S.hasCoat || S.money < 280 },
        { label: '二手电脑 $600', desc: S.hasLaptop ? '你的电脑还在' : '没有电脑在家写不了作业', disabled: S.hasLaptop || S.money < 600 },
        { label: '本学期交通月票 $45', desc: S.pass === se ? '已经买了' : '这学期坐街车和地铁不再付车费', disabled: S.pass === se || S.money < 45 },
        { label: '离开' },
      ],
    });
    if (i === 0) { add('money', -280, '羽绒服'); S.hasCoat = true; bus.emit('outfit'); }
    else if (i === 1) { add('money', -600, '二手电脑'); S.hasLaptop = true; }
    else if (i === 2) { add('money', -45, '交通月票'); S.pass = se; }
    else return;
  }
}

// ---------- 家 ----------
export async function goHome() {
  for (;;) {
    const i = await ui.choose({
      title: '🏠 公寓', text: `冰箱里有：${Object.keys(S.inv).filter((k) => S.inv[k] > 0).map((k) => ITEMS[k].name + '×' + S.inv[k]).join('、') || '什么都没有'}`,
      options: [
        { label: '做饭', desc: '省钱，还能回体力' },
        { label: '点外卖 $18', desc: '体力 +45，要付小费', disabled: S.money < 18 },
        { label: '写小组作业', desc: !S.gp || S.gp.graded ? '现在没有小组作业' : S.hasLaptop ? '用自己的电脑' : '你的电脑被偷了', disabled: !S.gp || S.gp.graded || !S.hasLaptop },
        { label: '给爸妈打电话', desc: '要生活费' },
        { label: '睡觉', desc: '结束今天' },
        { label: '出门' },
      ],
    });
    if (i === 0) await cook();
    else if (i === 1) await takeout();
    else if (i === 2) await gpOpen('home');
    else if (i === 3) await callParents();
    else if (i === 4) {
      if (!S.flags.classDone && S.minutes < 630) {
        const c = await ui.choose({ title: '现在睡？', text: `今天的${isExamDay() ? '考试' : '课'}还没去。睡了就算${isExamDay() ? '缺考' : '缺勤'}。`, options: [{ label: '还是去吧' }, { label: '不管了，睡' }] });
        if (c !== 1) continue;
      }
      bus.emit('sleep'); return;
    } else return;
  }
}
async function takeout() {
  const i = await ui.choose({
    title: '🛵 外卖到了', closable: false, text: '外卖小哥把刷卡机递过来，屏幕上是小费选项。他看着你。',
    options: [{ label: '18%（$3.2）' }, { label: '20%（$3.6）' }, { label: '25%（$4.5）' }, { label: '自定义：$0', desc: '心情 -4' }],
  });
  const tip = [3.2, 3.6, 4.5, 0][i];
  add('money', -(18 + tip), '外卖和小费'); add('energy', 45); add('mood', i === 3 ? -4 : 4); advance(30);
}

// ---------- 做饭小游戏 ----------
function cookGame(recipe) {
  return ui.custom((box, done, setKeys) => {
    const scores = []; let step = 0, pos = 0, dir = 1, zc = 50, zw = 26, lock = false, last = performance.now();
    const names = ['失手', '还行', '完美'];
    const render = () => {
      zc = 22 + Math.random() * 56; zw = Math.max(14, 26 - step * 3); pos = 0; dir = 1; lock = false;
      box.innerHTML = `<h2>🍳 ${esc(recipe.name)}</h2><p>第 ${step + 1}/${recipe.steps.length} 步：<b>${esc(recipe.steps[step])}</b></p>
        <p class="muted">红色指针走到绿色区域时按空格。深绿色是完美。</p>
        <div class="cookbar"><div class="zone" style="left:${zc - zw / 2}%;width:${zw}%"></div><div class="zone best" style="left:${zc - 4}%;width:8%"></div><div class="cur" id="cur"></div></div>
        <div class="opts"><button id="hit"><span class="k">␣</span><span>就是现在</span></button></div><p id="cookmsg">${scores.map((s) => names[s]).join(' · ')}</p>`;
      box.querySelector('#hit').addEventListener('click', hit);
    };
    const hit = () => {
      if (lock) return; lock = true;
      const d = Math.abs(pos - zc), s = d <= 4 ? 2 : d <= zw / 2 ? 1 : 0;
      scores.push(s);
      box.querySelector('#cookmsg').textContent = names[s] + (s === 0 ? '，有点糊了' : '');
      setTimeout(() => { step++; if (step >= recipe.steps.length) done(scores); else render(); }, 650);
    };
    setKeys((e) => { if (e.code === 'Space') { e.preventDefault(); hit(); } });
    const tick = (now) => {
      if (!box.isConnected) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (!lock) {
        pos += dir * (62 + step * 16) * dt;
        if (pos > 100) { pos = 100; dir = -1; } else if (pos < 0) { pos = 0; dir = 1; }
        const cur = box.querySelector('#cur'); if (cur) cur.style.left = pos + '%';
      }
      requestAnimationFrame(tick);
    };
    render(); requestAnimationFrame(tick);
  });
}
async function cook() {
  const can = (r) => Object.entries(r.need).every(([k, n]) => (S.inv[k] || 0) >= n);
  const i = await ui.choose({
    title: '🍳 做什么', text: '食材去唐人超市买。做得完美会多出一份便当，第二天能在手机里吃。',
    options: [...RECIPES.map((r) => ({ label: r.name, desc: Object.entries(r.need).map(([k, n]) => `${ITEMS[k].name} ${S.inv[k] || 0}/${n}`).join('，') + (r.share ? ' · 和朋友一起吃更香' : ''), disabled: !can(r) })), { label: '算了' }],
  });
  if (i < 0 || i >= RECIPES.length) return;
  const r = RECIPES[i];
  for (const [k, n] of Object.entries(r.need)) S.inv[k] -= n;
  const scores = await cookGame(r);
  const avg = scores.reduce((a, b) => a + b, 0) / (scores.length * 2), miss = scores.filter((s) => s === 0).length;
  const q = avg >= 0.85 ? 0 : avg >= 0.5 ? 1 : avg >= 0.25 ? 2 : 3;
  const friends = hooks.friendsNear(14);
  let mood = [r.mood * 1.5, r.mood, r.mood * 0.3, -8][q], note = '';
  if (r.share && !friends) { mood *= 0.6; note = '\n一个人涮火锅，有点冷清。'; }
  if (friends) { mood += 5 * friends; note = `\n${friends} 个朋友过来蹭饭，都说好吃。`; hooks.shareMeal(r.name, q); }
  advance(40);
  add('energy', r.energy * [1.1, 1, 0.7, 0.3][q]); add('mood', mood);
  if (q === 0) S.bento++;
  await ui.info(['完美出锅', '好吃', '能吃', '黑暗料理'][q], [`${r.name}做得很完美，还多出一份便当。`, `${r.name}味道不错。`, `${r.name}有点咸，凑合吃了。`, `这盘${r.name}已经看不出原来是什么了。`][q] + note);
  if (miss >= 2) {
    add('mood', -10); advance(30);
    await ui.info('🚨 烟雾报警器响了', '整栋楼的人都被你炒菜的油烟赶到了楼下。\n消防员上来看了一眼你的锅，叹了口气。');
  }
}

// ---------- 找爸妈要生活费 ----------
export async function callParents() {
  if (S.flags.asked) { ui.toast('今天已经找过爸妈了，明天再说'); return; }
  const se = seasonOf(), n = S.askCount[se] || 0, msgs = [];
  const chat = () => `<div class="chat">${msgs.map((m) => `<div class="msg ${m.me ? 'me' : ''}">${esc(m.t)}</div>`).join('')}</div>`;
  const mom = (t) => msgs.push({ t }), me = (t) => msgs.push({ t, me: true });
  mom(n ? '妈妈：又怎么了？' : '妈妈：宝贝，吃饭了吗？');
  const open = await ui.choose({
    title: '💬 妈妈', html: chat(),
    options: [
      { label: '"妈，最近学习特别忙，刚交完作业"', desc: '报喜：成绩和出勤好才管用' },
      { label: '"妈，这边物价又涨了，一棵白菜五刀"', desc: '卖惨：用多了就不灵' },
      { label: '"妈～想你了～"', desc: '撒娇' },
      { label: '"打钱。"', desc: '直球' },
    ],
  });
  if (open < 0) return;
  S.flags.asked = true; S.askCount[se] = n + 1;
  const att = Object.values(S.att), attRate = att.length ? att.reduce((s, a) => s + ({ ontime: 1, late: 0.5 }[a] || 0), 0) / att.length : 1;
  const g = gpa(), good = g == null ? attRate >= 0.75 : g >= 3 && attRate >= 0.6;
  let m = 1;
  if (open === 0) { me('妈，最近学习特别忙，刚交完作业'); if (good) { m += 0.25; mom('妈妈：好好好，学习要紧，别太累。'); } else { m -= 0.15; mom('妈妈：是吗？那成绩单发来我看看。'); } }
  if (open === 1) { me('妈，这边物价又涨了，一棵白菜五刀'); S.sobCount++; if (S.sobCount <= 2) { m += 0.15; mom('妈妈：这么贵？！那你别省，该吃就吃。'); } else { m -= 0.15; mom('妈妈：上次也这么说。你是不是乱花钱了？'); } }
  if (open === 2) { me('妈～想你了～'); m += 0.1; add('mood', 5); mom('妈妈：哎哟，是想妈妈了，还是想钱了？'); }
  if (open === 3) { me('打钱。'); if (Math.random() < 0.12) { m += 0.5; mom('爸爸：（抢过手机）这脾气像我！转了。'); } else { m -= 0.2; mom('妈妈：……你这孩子怎么说话的。'); } }
  const Q = [
    { q: '妈妈：最近课都去上了吗？', ok: attRate >= 0.75 },
    { q: '妈妈：成绩怎么样？', ok: g == null ? S.knowledge >= 30 : g >= 3 },
    { q: '妈妈：上次给的钱都花哪了？', ok: S.lost < 200 },
  ][Math.floor(Math.random() * 3)];
  mom(Q.q);
  const ans = await ui.choose({ title: '💬 妈妈', closable: false, html: chat(), options: [{ label: '说实话' }, { label: '往好了说', desc: '可能被拆穿' }, { label: '转移话题："妈你最近身体怎么样"' }] });
  if (ans === 0) { me(Q.ok ? '挺好的，都正常' : '说实话……不太好'); if (Q.ok) { m += 0.2; mom('妈妈：这才对嘛，妈妈放心了。'); } else { m -= 0.1; mom('妈妈：唉。知道说实话就好，下次注意。'); } }
  if (ans === 1) {
    me('特别好，你就放心吧');
    if (Q.ok || Math.random() > 0.35) { m += 0.15; mom('妈妈：那就好那就好。'); } else { m -= 0.45; add('mood', -10, '被拆穿了'); mom('妈妈：学校的邮件我都看到了！还骗我？'); }
  }
  if (ans === 2) { me('妈你最近身体怎么样'); mom('妈妈：我好着呢。别岔开话题……算了。'); }
  if (n >= 1) { m *= 0.4; mom('妈妈：这学期不是刚给过吗？省着点花。'); }
  m = clamp(m, 0.2, 1.7);
  const rmb = Math.round((7000 * m) / 100) * 100, rate = 4.9 + mulberry32(hash(S.seed, S.day, 31))() * 0.5, cad = Math.round(rmb / rate);
  mom(`【微信转账】¥${rmb}\n今日汇率 ${rate.toFixed(2)}，到账 $${cad}`); mom('妈妈：按时吃饭，别熬夜。');
  add('money', cad, '生活费到账');
  await ui.choose({ title: '💬 妈妈', closable: false, html: chat(), options: [{ label: '"谢谢妈！"' }] });
}

// ---------- 季节打卡点 ----------
export async function seasonalSpot(id) {
  const se = seasonOf();
  if (id === 'icecream') {
    if (S.flags.ice) { ui.toast('今天吃过了'); return; }
    if (S.money < 4.5) { ui.toast('钱不够', 'bad'); return; }
    S.flags.ice = true; add('money', -4.5, '冰淇淋'); add('mood', 10); return;
  }
  if (S.flags[id]) { ui.toast('今天来过了，明天再来'); return; }
  S.flags[id] = true; advance(20);
  if (id === 'park') {
    add('mood', [10, 8, 10, 8][se], ['看了一会儿红枫', '堆了个歪歪扭扭的雪人', '樱花开了，拍了九宫格', '在草地上躺了一会儿'][se]);
    if (se === 1) add('energy', -5);
  } else {
    add('mood', se === 1 ? 3 : 8, se === 1 ? '湖面结冰了，风很大' : '在湖边吹风发呆');
  }
}

// ---------- 手机 ----------
export async function openPhone() {
  const i = await ui.custom((box, done, setKeys) => {
    const apps = [['📅', '今日安排'], ['💬', '爸妈'], ['👥', '小组群'], ['🍱', `吃便当 ×${S.bento}`], ['📊', '成绩单'], ['❓', '怎么玩']];
    box.innerHTML = `<h2>📱 手机</h2><div class="apps">${apps.map((a, k) => `<button data-i="${k}"><span>${a[0]}</span>${k + 1} ${esc(a[1])}</button>`).join('')}</div><p class="muted">数字键选择 · Esc 关闭</p>`;
    box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => done(Number(b.dataset.i))));
    setKeys((e) => { const n = Number(e.key) - 1; if (n >= 0 && n < apps.length) done(n); });
  }, true);
  if (i === 0) await ui.info('📅 今日安排', todayText());
  if (i === 1) await callParents();
  if (i === 2) { if (S.gp) await gpOpen('phone'); else await ui.info('👥 小组群', '这学期的小组作业还没发布。每学期第一天下课后发布。'); }
  if (i === 3) { if (S.bento > 0) { S.bento--; add('energy', 30, '吃了便当'); } else ui.toast('没有便当。做饭做到完美才会多出一份'); }
  if (i === 4) await ui.info('📊 成绩单', reportText());
  if (i === 5) await ui.info('❓ 怎么玩', helpText());
}
function todayText() {
  const info = dayInfo(), d = dayInSeason(), tr = { normal: '正常', delay: '晚点，班次少', down: '全天停运', crowded: '早高峰很挤' };
  const lines = [
    isExamDay() ? '09:00 期末考试（教学楼，9:10 后算迟到，10:00 锁门）' : '09:00 上课（教学楼，9:10 前到算准时，9:40 后算缺勤）',
    `天气：${info.weatherName} ${info.temp}°C`,
    `街车：${tr[info.streetcar]}`,
    `地铁：${info.subway === 'down' ? '信号故障，10:30 前停运' : tr[info.subway]}`,
    d === DPS ? '今晚出这学期的总评。' : `小组作业：第 3 天晚上截止（今天是第 ${d} 天）。`,
    `下次交房租：${DPS - d + 1} 天后，${fmtMoney(RENT)}。`,
    '24:00 前要回家睡觉。',
  ];
  return lines.join('\n');
}
function reportText() {
  const lines = S.results.map((r, i) => `${SEASONS[i % 4].name}季学期：${r.letter}（总评 ${Math.round(r.total)}：出勤 ${Math.round(r.att)}，平时 ${Math.round(r.part)}，小组 ${Math.round(r.proj)}，考试 ${Math.round(r.exam)}）`);
  const se = seasonOf(), cur = gradeSeason(se), qz = S.quiz[se] || { right: 0 };
  lines.push(`本学期到现在：出勤 ${Math.round(cur.att)}，课堂答对 ${qz.right}/6，已复习考点 ${examQuestions().filter((q) => S.known.includes(q)).length}/6`);
  lines.push('总评＝出勤 10%＋平时 15%＋小组作业 30%＋考试 45%');
  const g = gpa(); lines.push(`累计 GPA：${g == null ? '还没有' : g.toFixed(2)}`);
  if (S.misconduct) lines.push(`学术诚信记录：${S.misconduct} 次`);
  return lines.join('\n');
}
const helpText = () => [
  '每天 7:30 起床，9:00 前赶到教学楼。',
  '走路免费；街车在站台等车，车到了按 E 上车；地铁最快，但经常停运。',
  '每学期 4 天：前 3 天上课，第 4 天考试。第 1 天发布小组作业，第 3 天晚上截止。',
  '每学期第 1 天交房租。钱不够就找爸妈。',
  '被人尾随：回头盯住他，或者跑远。晚上别走后巷和公园。',
  '冬天要买羽绒服，跑步踩到冰会滑倒。',
  '联机时和朋友走在一起，小偷和劫匪不敢靠近。',
].join('\n');
