# 留子模拟器

俯视 3D 的留学生活模拟游戏。第一张地图：加拿大 · 多伦多。

- 每天通勤上课（走路、街车、地铁），四季变化
- 上课点名、考试、小组作业、做饭、防偷防抢、找爸妈要生活费
- 单人，或者用房间码最多 4 人联机

## 本地运行

```
node dev-server.mjs
```

然后打开 http://localhost:5178

## 目录

- `src/mapdata.js` 地图数据（做新地图时照着再写一份）
- `src/world.js` 场景搭建和季节
- `src/acts.js` 上课、考试、做饭、生活费等玩法
- `src/group.js` 小组作业
- `src/net.js` 联机
- `vendor/` Three.js 和 PeerJS（各自的开源许可证在同目录）
