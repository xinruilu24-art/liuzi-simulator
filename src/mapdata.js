// 多伦多地图数据（之后做英国地图时，照这个结构再写一份）
// 坐标：x 向东，z 向南（南边是湖）
export const MAP = {
  id: 'toronto', name: '多伦多',
  bounds: { minX: -148, maxX: 128, minZ: -113, maxZ: 85.2 },
  ew: [{ z: -75, name: '布鲁尔街' }, { z: -10, name: '学院街' }, { z: 50, name: '皇后街' }],
  ns: [{ x: -110, name: '巴瑟斯特街' }, { x: -45, name: '士巴丹拿道' }, { x: 20, name: '大学道' }, { x: 85, name: '央街' }],
  rows: { A: [-115, -82], B: [-68, -17], C: [-3, 43], D: [57, 78] },
  cols: { 0: [-150, -117], 1: [-103, -52], 2: [-38, 13], 3: [27, 78], 4: [92, 130] },
  spawn: { x: -80, z: -87.5 },
  pois: [
    { id: 'home', label: '🏠 公寓', x: -80, z: -89.5, r: 3.4, hint: '回家' },
    { id: 'hall', label: '🎓 教学楼', x: 61, z: -16.2, r: 3.6, hint: '进教学楼' },
    { id: 'library', label: '📚 图书馆', x: 36, z: -16.2, r: 3.2, hint: '进图书馆' },
    { id: 'cafe', label: '☕ 枫糖咖啡', x: -22, z: -16.2, r: 3.2, hint: '进咖啡店' },
    { id: 'grocery', label: '🛒 唐人超市', x: -62, z: -15.8, r: 3.4, hint: '进超市' },
    { id: 'mall', label: '🛍 商场', x: 110, z: -15.8, r: 3.6, hint: '进商场' },
    { id: 'park', label: '🌳 公园长椅', x: -70, z: 15, r: 3, hint: '坐一会儿' },
    { id: 'lake', label: '🌊 湖边', x: 40, z: 81.5, r: 3.2, hint: '看湖' },
    { id: 'icecream', label: '🍦 冰淇淋车', x: 14, z: 80.5, r: 3.2, hint: '买冰淇淋', season: 3 },
  ],
  stations: [
    { id: 'west', name: '西区站', x: -57, z: -64, tx: -57, tz: -69.8 },
    { id: 'campus', name: '大学站', x: 31.5, z: 1, tx: 31.5, tz: -4.6 },
    { id: 'union', name: '联合站', x: 72, z: 61, tx: 72, tz: 55.6 },
  ],
  tram: {
    path: [[-45, -70], [-45, -10], [80, -10]],
    stops: [
      { name: '士巴丹拿站', s: 3 },
      { name: '唐人街站', s: 52 },
      { name: '校园站', s: 153 },
      { name: '央街站', s: 182 },
    ],
  },
};

export const inAlley = (x, z) => x > -38 && x < 13 && z > -68 && z < -17 && Math.abs(x - z - 30) < 6;
export const inPark = (x, z) => x > -103 && x < -52 && z > -3 && z < 43;
export function nearRoad(x, z, d = 8) {
  return MAP.ew.some((r) => Math.abs(z - r.z) < d) || MAP.ns.some((r) => Math.abs(x - r.x) < d);
}
// 黑灯瞎火的地方：后巷、公园里面、湖边西段
export const isDark = (x, z) => inAlley(x, z) || (!nearRoad(x, z) && (inPark(x, z) || (z > 57 && x < -38)));

// 街车线路上，距离起点 s 处的位置和朝向
export function tramPoint(s) {
  const p = MAP.tram.path;
  let acc = 0;
  for (let i = 0; i < p.length - 1; i++) {
    const dx = p[i + 1][0] - p[i][0], dz = p[i + 1][1] - p[i][1], len = Math.hypot(dx, dz);
    if (s <= acc + len || i === p.length - 2) {
      const t = Math.min(1, Math.max(0, (s - acc) / len));
      return { x: p[i][0] + dx * t, z: p[i][1] + dz * t, tx: dx / len, tz: dz / len };
    }
    acc += len;
  }
}
// 站台在路边的位置（玩家上下车的地方）
export function stopPlatform(stop) {
  const p = tramPoint(stop.s);
  // 朝东走的路段，站台在北侧人行道；朝南走的路段，站台在西侧
  return p.tx > 0.5 ? { x: p.x, z: p.z - 5.6 } : { x: p.x - 5.6, z: p.z };
}
