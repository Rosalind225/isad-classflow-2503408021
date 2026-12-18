# 实施成果（D5）

> 阶段：**阶段五**（Week 15 · 第二部分）　对应教材第 8 章
> 上游：`../04-详细设计.md`（ER/DDL/时序/界面/安全）　｜　下游：`../06-测试报告.md`（用例与缺陷）

v1.1.0 的可运行代码。基线是课程组发放的 ClassFlow v1.0，本目录只放**改动后**的文件与配套工具。

## 文件职责

| 文件 | 大小 | 职责 | 相对 v1.0 |
| --- | --- | --- | --- |
| `classflow.js` | 74.0 KB | 悬浮条 UI、名单导入与预览、考勤、随机点名、互动面板、统计、各类弹窗 | 改造（新增校验渲染、统计面板、点名、归档入口、可配置仓库） |
| `classflow-core.js` | 29.5 KB | 纯函数层：校验 / 统计 / CSV / 哈希 / 脱敏 / 口令 / 课堂码 / 点名 / 归档（UMD，浏览器与 Node 共用） | **新增** |
| `classflow-cloud.js` | 13.6 KB | 云端数据层（8 个方法）+ 串行轮询调度 + 身份与口令校验 | 重写（去掉明文口令，改 PBKDF2；`poll` 重写；新增 4 个方法） |
| `classflow-archive.js` | 12.7 KB | 课堂数据归档：收集 → 生成 8 文件 → 导出 JSON 包 / 串行提交仓库 | **新增** |
| `classflow-addon.css` | 4.6 KB | 新增组件样式、40 px 可点区域、`:focus-visible`、减弱动效 | **新增** |
| `tools/` | — | 测试、Mock、演示台、命令行工具 | **新增** |
| `示例归档/` | — | 样例归档包（12 学生 / 4 弹幕 / 2 题 / 25 作答）+ 解包结果（8 文件） | **新增** |
| `关键实现说明.md` | — | A1–A5 逐项实现说明：改了什么 / 关键函数 / 验证命令与证据 / 功能边界 | **新增** |

## 引入顺序（必须）

```html
<script src="classflow-core.js"></script>
<script src="classflow-cloud.js"></script>
<script src="classflow-archive.js"></script>
<script src="classflow.js"></script>
```

`classflow.js` 顶部有 `core()` / `cloud()` / `archiveMod()` 三个取值函数，缺任何一个都会优雅降级（功能不可用但不报错），**顺序错则会缺失对应能力**。

## tools/ 用法

| 脚本 | 命令 | 作用 |
| --- | --- | --- |
| `test-core.mjs` | `node tools/test-core.mjs` | 17 条：校验、统计、CSV、脱敏、口令、课堂码、点名、归档 |
| `test-live-sync.mjs` | `node tools/test-live-sync.mjs` | 8 条：串行轮询、退避封顶、恢复、身份 120 分钟、口令校验、无明文 |
| `test-dedup.mjs` | `node tools/test-dedup.mjs` | 6 条：分页追平、空课堂不空转、去重容量、游标不倒退、课堂隔离 |
| `test-static.mjs` | `node tools/test-static.mjs` | 9 条：无硬编码仓库、无调试输出、语法、无令牌形态、无障碍样式、六按钮 |
| `test-misc.mjs` | `node tools/test-misc.mjs` | 8 条：状态归一、名单序列化、姓名脱敏、随机串、种子随机、路径与选项解析、无 WebCrypto 降级 |
| `check-regression.mjs` | `node tools/check-regression.mjs` | R1–R10：v1.0 五类功能回归（函数存在性、扩展名分支、六态、存储键、上传三件套、弹幕开关、练习入口、六按钮、对外 API、无重复声明） |
| `bench-parse.mjs` | `node tools/bench-parse.mjs` | NFR-01：500 行导入耗时（10 轮） |
| `mock-cloud-sdk.js` | 被其他脚本载入 | 内存版云端 SDK；`MockCloud.fail(true/false)`、`.stats()`、`.latency(ms)` |
| `demo.html` + `demo-driver.js` | 起静态服务后打开 | 离线演示台：b1 名单预览 / b2 统计 / b3 点名 / b4 归档预览 / b5 断网 / b6 恢复 / bReset |
| `make-teacher-record.mjs` | `node tools/make-teacher-record.mjs "新口令"` | 生成 `teacherAuth` 记录（PBKDF2-SHA256，120000 次） |
| `sample-archive.mjs` | `node tools/sample-archive.mjs` | 生成样例归档包 `示例归档/classflow-20261211-ISAD-14.json` |
| `unpack-archive.mjs` | `node tools/unpack-archive.mjs "示例归档\classflow-20261211-ISAD-14.json" "示例归档"` | 解包并逐文件校验 sha256 |

> `unpack-archive.mjs` 的**第二个参数是「落盘基准目录」**，程序会在其下再建 `<会话ID>/` 子目录。传成 `"示例归档\20261211-ISAD-14"` 会得到 `20261211-ISAD-14\20261211-ISAD-14\`（本次曾误用一次，已清理）。

## 演示口令

`ISAD-ClassFlow@2026` —— 仅用于考场演示；四个运行时脚本（`classflow*.js`）里只存在其 PBKDF2 记录（`iter=120000`），明文只出现在演示台 `tools/demo.html`、`tools/demo-driver.js` 与文档说明中；`test-live-sync.mjs` 第 7 条用**动态拼接**的旧串断言源码不含明文（避免测试文件本身成为泄露点）。

## 运行环境

Node ≥ 20（本次验证 22.23.2）；浏览器需支持 `crypto.subtle`（Chrome/Edge ≥119、Firefox ≥120）。**`file://` 下 Chrome 属非安全上下文，教师口令校验会被拒绝并提示**，请用 `http://localhost` 访问。

## 与 v1.0 的关系

v1.0 的 `app.js`、`style.css`、`index.html`、`vendor/xlsx.full.min.js` 保持原样，本目录不重复存放。若要做 Excel 导入，请把 `vendor/` 目录放到页面上一级（`classflow.js` 里路径为 `../vendor/xlsx.full.min.js`）；CSV/TSV/TXT/JSON 与直接粘贴不受影响。