import { S, SEASONS, seasonOf, dayInSeason, dayInfo, WEEKDAYS, gpa } from './state.js';
import { bus, fmtMoney, fmtTime, esc } from './util.js';
import { MAP, stopPlatform } from './mapdata.js';

const $ = (id) => document.getElementById(id);
let keyHandler = null, resolver = null;

function openBox(html, closable) {
  $('overlay').classList.remove('hidden');
  $('overlay-box').innerHTML = html;
  ui.open = true; ui.closable = closable;
  if (S.mode === 'play') S.paused = !S.mp;
}
function closeBox() {
  $('overlay').classList.add('hidden');
  $('overlay-box').innerHTML = '';
  ui.open = false; keyHandler = null; resolver = null;
  if (S.mode === 'play') S.paused = false;
}

export const ui = {
  open: false, closable: true,

  toast(text, kind = '') {
    const d = document.createElement('div');
    d.className = 'toast ' + kind; d.textContent = text;
    $('toasts').appendChild(d);
    while ($('toasts').children.length > 6) $('toasts').firstChild.remove();
    setTimeout(() => d.remove(), 4200);
  },
  hint(text) {
    const h = $('hint');
    if (!text) { h.classList.add('hidden'); return; }
    if (h.dataset.t !== text) { h.dataset.t = text; h.innerHTML = '<kbd>E</kbd>' + esc(text); }
    h.classList.remove('hidden');
  },
  alert(text) {
    const a = $('alert');
    if (!text) { a.classList.add('hidden'); return; }
    a.textContent = text; a.classList.remove('hidden');
  },

  // 选项弹窗：返回选中的序号，按 Esc 关掉返回 -1
  choose({ title, text = '', options, closable = true, html = '' }) {
    return new Promise((res) => {
      const opts = options.map((o, i) => `<button data-i="${i}" ${o.disabled ? 'disabled' : ''}><span class="k">${i + 1}</span><span>${esc(o.label)}${o.desc ? `<small>${esc(o.desc)}</small>` : ''}</span></button>`).join('');
      openBox(`<h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${html}<div class="opts">${opts}</div>${closable ? '<p class="muted">数字键选择 · Esc 关闭</p>' : '<p class="muted">数字键选择</p>'}`, closable);
      const done = (i) => { closeBox(); res(i); };
      resolver = done;
      $('overlay-box').querySelectorAll('.opts button').forEach((b) => b.addEventListener('click', () => done(Number(b.dataset.i))));
      keyHandler = (e) => {
        const n = Number(e.key) - 1;
        if (n >= 0 && n < options.length && !options[n].disabled) done(n);
      };
    });
  },
  info(title, text, btn = '好') { return ui.choose({ title, text, options: [{ label: btn }], closable: false }); },

  // 自定义弹窗（小游戏用）：render(box, done)
  custom(render, closable = false) {
    return new Promise((res) => {
      openBox('', closable);
      const done = (v) => { closeBox(); res(v); };
      resolver = done;
      render($('overlay-box'), done, (fn) => { keyHandler = fn; });
    });
  },
  cancel() { if (ui.open && resolver) resolver(-1); },

  chat(name, text) {
    const d = document.createElement('div');
    d.innerHTML = `<b>${esc(name)}</b>：${esc(text)}`;
    $('chatlog').appendChild(d);
    while ($('chatlog').children.length > 6) $('chatlog').firstChild.remove();
    setTimeout(() => d.remove(), 14000);
  },

  updateHud(goal) {
    const se = SEASONS[seasonOf()], info = dayInfo();
    $('st-date').textContent = `第 ${S.day} 天 · ${se.icon} ${se.name}季 ${WEEKDAYS[dayInSeason() - 1]} · ${fmtTime(S.minutes)}`;
    const tr = { normal: '正常', delay: '晚点', down: '停运', crowded: '很挤' };
    $('st-weather').textContent = `${info.weatherName} ${info.temp}°C · 街车${tr[info.streetcar]} · 地铁${tr[info.subway]}`;
    const g = gpa(), low = (v) => (v < 25 ? ' class="low"' : '');
    $('st-stats').innerHTML =
      `<span${S.money < 100 ? ' class="low"' : ''}>💵 <b>${fmtMoney(S.money)}</b></span><span${low(S.energy)}>⚡ 体力 <b>${Math.round(S.energy)}</b></span>` +
      `<span${low(S.mood)}>😊 心情 <b>${Math.round(S.mood)}</b></span><span>📚 学业 <b>${Math.round(S.knowledge)}</b></span>` +
      `<span>🎓 GPA <b>${g == null ? '—' : g.toFixed(2)}</b></span><span>🍱 便当 <b>${S.bento}</b></span>`;
    $('panel-goal').innerHTML = goal;
  },

  drawMinimap(me, others, trams) {
    const c = $('minimap'), ctx = c.getContext('2d'), k = 0.72;
    const X = (x) => (x + 150) * k + 4, Z = (z) => (z + 115) * k + 2;
    const se = seasonOf();
    ctx.fillStyle = ['#c2cf85', '#eef2f6', '#b5e09c', '#93cf80'][se]; ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = se === 1 ? '#d3e6f0' : '#7cc0e6'; ctx.fillRect(0, Z(86), c.width, c.height);
    ctx.fillStyle = '#c9a67a'; ctx.fillRect(0, Z(78), c.width, 8 * k);
    ctx.fillStyle = ['#a4b86a', '#dfe7ee', '#8fd07c', '#6fb85f'][se]; ctx.fillRect(X(-103), Z(-3), 51 * k, 46 * k); ctx.fillRect(X(27), Z(-3), 51 * k, 46 * k);
    ctx.strokeStyle = '#8b90a0'; ctx.lineWidth = 5;
    ctx.beginPath();
    for (const r of MAP.ew) { ctx.moveTo(0, Z(r.z)); ctx.lineTo(c.width, Z(r.z)); }
    for (const r of MAP.ns) { ctx.moveTo(X(r.x), 0); ctx.lineTo(X(r.x), Z(80)); }
    ctx.stroke();
    ctx.strokeStyle = '#8b90a0'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(X(-38), Z(-68)); ctx.lineTo(X(13), Z(-17)); ctx.stroke();
    ctx.strokeStyle = '#d8343e'; ctx.lineWidth = 1.6; ctx.beginPath();
    MAP.tram.path.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Z(p[1])) : ctx.moveTo(X(p[0]), Z(p[1]))));
    ctx.stroke();
    ctx.font = '11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const p of MAP.pois) { if (p.season != null && p.season !== se) continue; ctx.fillText([...p.label][0], X(p.x), Z(p.z) - 6); }
    for (const s of MAP.stations) ctx.fillText('🚇', X(s.x), Z(s.z));
    ctx.fillStyle = '#d8343e';
    for (const s of MAP.tram.stops) { const p = stopPlatform(s); ctx.fillRect(X(p.x) - 2, Z(p.z) - 2, 4, 4); }
    for (const t of trams) { ctx.fillStyle = '#b0222c'; ctx.fillRect(X(t.x) - 3, Z(t.z) - 3, 6, 6); }
    for (const o of others) { ctx.fillStyle = '#3f6fd9'; ctx.beginPath(); ctx.arc(X(o.x), Z(o.z), 3.5, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(X(me.x), Z(me.z), 5.5, 0, 7); ctx.fill();
    ctx.fillStyle = '#e8322e'; ctx.beginPath(); ctx.arc(X(me.x), Z(me.z), 3.8, 0, 7); ctx.fill();
  },
};

bus.on('toast', (t, k) => ui.toast(t, k));
window.addEventListener('keydown', (e) => {
  if (!ui.open) return;
  if (e.key === 'Escape' && ui.closable) { ui.cancel(); return; }
  if (keyHandler) keyHandler(e);
});
