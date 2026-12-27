import { mulberry32, hash, clamp, shuffle, bus } from './util.js';
import { QUESTIONS } from './data.js';

export const SEASONS = [
  { id: 'fall', name: '秋', icon: '🍁' },
  { id: 'winter', name: '冬', icon: '❄️' },
  { id: 'spring', name: '春', icon: '🌸' },
  { id: 'summer', name: '夏', icon: '☀️' },
];
export const DPS = 4;            // 每个季节（学期）4 天，第 4 天考试
export const TOTAL_DAYS = 16;
export const WEEKDAYS = ['周一', '周二', '周三', '周四'];
export const RENT = 1250;
export const FARE = 3.3;
export const DAY_START = 450;    // 7:30
export const CLOCK_SPEED = 1.5;  // 每真实秒走 1.5 游戏分钟

// 主菜单阶段先放一份占位状态，背景里的城市要用到天数和时间
export const S = { mode: 'menu', seed: 1, day: 1, minutes: 840, paused: false, mp: false, money: 0, energy: 100, mood: 70, flags: {}, inv: {}, results: [] };

export function newGame({ name, look, seed }) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, {
    mode: 'play', name, look, seed,
    day: 1, minutes: DAY_START, paused: false, mp: false,
    money: 1200, energy: 100, mood: 70, knowledge: 0,
    hasCoat: false, hasLaptop: true, pass: -1,
    inv: {}, bento: 0,
    att: {}, quiz: {}, known: [], exam: {}, proj: {}, results: [],
    misconduct: 0, askCount: {}, sobCount: 0, lost: 0,
    flags: {}, gp: null, asleep: false, lateNight: false,
  });
}

export const seasonOf = (day = S.day) => Math.floor((day - 1) / DPS) % 4;
export const dayInSeason = (day = S.day) => ((day - 1) % DPS) + 1;
export const isExamDay = (day = S.day) => dayInSeason(day) === DPS;
export const season = () => SEASONS[seasonOf()];

// 每天的天气和交通状况：由种子决定，联机时所有人算出的结果一样
const infoCache = {};
export function dayInfo(day = S.day) {
  const key = S.seed + ':' + day;
  if (infoCache[key]) return infoCache[key];
  const rng = mulberry32(hash(S.seed, day, 77));
  const se = SEASONS[seasonOf(day)].id;
  const table = {
    fall: ['clear', 'clear', 'clear', 'rain', 'windy'],
    winter: ['snow', 'snow', 'blizzard', 'clear'],
    spring: ['rain', 'rain', 'clear', 'clear'],
    summer: ['clear', 'clear', 'hot', 'storm'],
  }[se];
  let weather = table[Math.floor(rng() * table.length)];
  let streetcar = 'normal', subway = 'normal';
  const r1 = rng(), r2 = rng();
  const bad = weather === 'blizzard' || weather === 'storm';
  if (r1 < (bad ? 0.25 : 0)) streetcar = 'down';
  else if (r1 < (bad ? 0.75 : se === 'winter' ? 0.4 : 0.28)) streetcar = 'delay';
  if (r2 < (bad ? 0.45 : se === 'winter' ? 0.3 : 0.18)) subway = 'down';
  else if (r2 < 0.5) subway = 'crowded';
  if (day === 1) { weather = 'clear'; streetcar = 'normal'; subway = 'normal'; }
  const names = { clear: '晴', rain: '小雨', windy: '大风', snow: '小雪', blizzard: '暴风雪', hot: '高温', storm: '雷阵雨' };
  const temp = { fall: 12, winter: -14, spring: 9, summer: 27 }[se] + Math.round(rng() * 6 - 3) + (weather === 'blizzard' ? -8 : weather === 'hot' ? 7 : 0);
  return (infoCache[key] = { weather, weatherName: names[weather], temp, streetcar, subway });
}

// 加减属性，并弹提示
const LIMITS = { energy: [0, 100], mood: [0, 100], knowledge: [0, 100] };
const LABEL = { money: '💵', energy: '⚡体力', mood: '😊心情', knowledge: '📚学业' };
export function add(stat, delta, why) {
  if (!delta) return;
  const lim = LIMITS[stat];
  S[stat] = lim ? clamp(S[stat] + delta, lim[0], lim[1]) : S[stat] + delta;
  const n = stat === 'money' ? (delta > 0 ? '+$' : '-$') + Math.abs(Math.round(delta * 10) / 10) : (delta > 0 ? '+' : '') + Math.round(delta);
  bus.emit('toast', `${LABEL[stat]} ${n}${why ? ' · ' + why : ''}`, delta > 0 ? 'good' : 'bad');
}
export function canPay(amount) { return S.money >= amount; }

// 单人时跳过一段时间；联机时时钟是大家共用的，不跳
export function advance(min) {
  if (S.mp) return;
  S.minutes = Math.min(S.minutes + min, 1439);
}

// 题目安排：每学期 10 题里，上课用前 6 题（每天 2 题），考试考其中 4 题加 2 道没讲过的
export function seasonPool(se = seasonOf()) {
  const rng = mulberry32(hash(S.seed, se, 501));
  return shuffle(rng, [...Array(10).keys()]).map((i) => se * 10 + i);
}
export function classQuestions(day = S.day) {
  const pool = seasonPool(seasonOf(day)), d = dayInSeason(day);
  return [pool[(d - 1) * 2], pool[(d - 1) * 2 + 1]];
}
export function examQuestions(se = seasonOf()) {
  const pool = seasonPool(se), rng = mulberry32(hash(S.seed, se, 502));
  return shuffle(rng, [...shuffle(rng, pool.slice(0, 6)).slice(0, 4), pool[6], pool[7]]);
}
export const question = (id) => QUESTIONS[id];

// 学期总评
export function gradeSeason(se) {
  const days = [1, 2, 3].map((d) => se * DPS + d);
  const att = days.reduce((s, d) => s + ({ ontime: 1, late: 0.5 }[S.att[d]] || 0), 0) / 3 * 100;
  const qz = S.quiz[se] || { right: 0 };
  const part = Math.min(100, (qz.right / 6) * 100);
  const proj = S.proj[se] ?? 0, exam = S.exam[se] ?? 0;
  const total = att * 0.1 + part * 0.15 + proj * 0.3 + exam * 0.45;
  const scale = [[85, 'A', 4.0], [80, 'A-', 3.7], [77, 'B+', 3.3], [73, 'B', 3.0], [70, 'B-', 2.7], [67, 'C+', 2.3], [63, 'C', 2.0], [60, 'C-', 1.7], [50, 'D', 1.0], [-1, 'F', 0]];
  const [, letter, gpa] = scale.find(([m]) => total >= m);
  return { att, part, proj, exam, total, letter, gpa };
}
export function gpa() {
  if (!S.results.length) return null;
  return S.results.reduce((s, r) => s + r.gpa, 0) / S.results.length;
}

const SAVE_KEY = 'liuzi-sim-save-v1';
export function save() {
  if (S.mp) return;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch { /* 存不了就算了 */ }
}
export function hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch { return false; } }
export function loadSave() {
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (!d || !d.day) return false;
    for (const k of Object.keys(S)) delete S[k];
    Object.assign(S, d, { mode: 'play', paused: false, mp: false, asleep: false });
    return true;
  } catch { return false; }
}
export function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch { /* 忽略 */ } }
