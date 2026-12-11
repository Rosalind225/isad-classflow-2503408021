# 课堂数据归档 · 第14次课

- 会话 ID：`20261211-ISAD-14`
- 课堂号：`ISAD`
- 归档时间：2026-12-11T08:40:00
- 生成工具：ClassFlow v1.1 `classflow-archive.js`（schema 1.0）

| 文件 | 格式 | 字段口径 |
| --- | --- | --- |
| `manifest.json` | JSON | 会话元信息、计数、隐私策略、各文件 sha256 |
| `roster.snapshot.json` | JSON | 名单与考勤状态快照；学号以 sha256 指纹 + 后四位替代 |
| `attendance.csv` | CSV(UTF-8 BOM) | 序号 / 学号指纹 / 后四位 / 姓名 / 专业 / 状态 / 备注 / 归档时间 |
| `danmaku.jsonl` | JSON Lines | 每行一条：id / ts / nickname / content / visible |
| `questions.json` | JSON | 题目、选项、正确答案、解析与单题统计 |
| `answers.csv` | CSV(UTF-8 BOM) | 作答明细，含判定与是否重复提交 |
| `stats.json` | JSON | 逐题选项分布与正确率汇总 |

提交频率：下课时全量归档一次；课中可每 5 分钟增量归档一次（只增不改）。
隐私边界：原始学号不进入仓库；姓名按课堂实名保留，如需匿名归档可在导出时开启姓名脱敏。
