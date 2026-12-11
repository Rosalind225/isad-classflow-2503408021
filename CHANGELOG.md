# CHANGELOG

本作品基于课程组发放的 **ClassFlow v1.0** 原型（原 `classflow.js` 1143 行 / `classflow-cloud.js` 208 行），
按《信息系统分析与设计》期末上机考试的要求演进为 **v1.1.0**。
以下按版本记录差异，字段口径与 `04-详细设计.md` 一致。

---

## [v1.1.0] — 2026-12-11

### 新增（Added）

**纯函数层 `classflow-core.js`（UMD，v1.1.0 / schema 1.0，29.5 KB）**
- `normalizeStudentId / isStudentIdValid`：学号归一化与校验（8–12 位数字，兼容全角与空格）
- `validateImport()`：逐行校验（行号、重复、非法学号、缺姓名、专业缺省）、`summary` 六项计数、`problems` 明细
- `toStudents / buildRosterPayload()`：名单对象与 `选课名单.json` 序列化（专业缺省填「未填写」）
- `computeStats()`：去重取首次、选项占比、正确率、未作答、重复提交、无效选项
- `toCsv / statsToCsv()`：UTF-8 BOM、逗号与引号转义、统计表含合计行
- `sha256Hex / maskStudentId / maskName`：纯 JS 哈希（浏览器与 Node 结果一致）、学号指纹（前 10 位）、姓名脱敏（保留姓氏）
- `makeTeacherRecord / verifyTeacherCode`：PBKDF2-HMAC-SHA256（120000 次迭代）+ 定时安全比较
- `makeClassCode / hashClassCode / verifyClassCode`：一次性课堂码（默认 10 分钟失效）
- `seedFromString / mulberry32 / pickStudent / pickOrder`：可复现随机点名（同种子同结果、支持排除已抽中者）
- `createDedup(maxSize)`：定容去重集合（默认保留 800 条）
- `buildArchive()`：一次生成 8 个归档文件与 `manifest.json`（含逐文件 sha256）

**归档模块 `classflow-archive.js`（12.7 KB）**
- `collect / build / toBundleJson / downloadBundle / commitBundle / open`
- 提交顺序固定「先数据、后 manifest」；单文件失败即中止并保留已成功文件；重跑幂等

**样式 `classflow-addon.css`（4.6 KB）**
- 新增组件类名；可点区域 ≥ 40 px；`:focus-visible` 3 px 描边；`prefers-reduced-motion` 关闭动画

**云端数据层新增方法（`classflow-cloud.js`）**
- `fetchAllDanmaku(limit)`（≤1000）、`fetchQuestionDetail(id)`（含答案列，无权限时降级）、`fetchRoomAnswers(questions)`、`healthCheck()`
- `poll(task, ms, hooks)` 改为返回控制器 `{stop, kick, isRunning, failCount}`

**工具与测试（`tools/`）**
- `test-core.mjs`（17）、`test-live-sync.mjs`（8）、`test-dedup.mjs`（6）、`test-static.mjs`（9）、`test-misc.mjs`（8）——共 **48 条**，零第三方依赖
- `mock-cloud-sdk.js`（内存 Mock：`createWorkBuddyCloud → database.from().insert/update/select` 链式）
- `demo.html` + `demo-driver.js`（离线演示台，含失败注入与恢复按钮）
- `bench-parse.mjs`（NFR-01 性能基准）、`make-teacher-record.mjs`（生成口令记录）、`sample-archive.mjs`（样例归档包）、`unpack-archive.mjs`（解包并逐文件校验）
- `示例归档/`：`classflow-20261211-ISAD-14.json` 及解包目录（8 文件）

**文档**
- `01-规划与可行性.md`、`02-需求分析.md`、`03-总体设计.md`、`04-详细设计.md`、`06-测试报告.md`、`07-部署交付.md`、`08-AI交互过程证明.md` 及 `08-AI交互过程证明/对话原始记录.md`、`核验输出/01–09*.txt`

### 变更（Changed）

| 项 | v1.0 | v1.1 |
| --- | --- | --- |
| 名单预览 | 只渲染前 8 行 | 全量渲染 + 行号列 + 错误行标红 + 汇总条 + 问题明细 + 「显示全部」 |
| 名单导入 | 解析后直接写入，遇重复 `return` | 解析 → 校验 → 汇总 → 导入，逐行给原因 |
| 互动轮询 | `setInterval` 裸轮询，请求叠加 | `setTimeout` 串行链，上一轮未返回不发下一轮；指数退避 2 s→30 s（封顶）；`kick()` 立即补拉 |
| 进入课堂 | `lastDm = 0`，回放全部历史 | 先 bootstrap 取最大 id 作为游标，再增量拉取 |
| 教师鉴权 | `CFG.teacherCode = "isad-teacher-2026"` 明文比较 | 只存 PBKDF2 记录（salt + 120000 次迭代哈希），校验走 `crypto.subtle` |
| 教师会话 | 验证一次永久有效 | `verifiedAt` + 120 分钟时限，超时需重新校验 |
| 答题统计 | 只算 4 个桶的人数和百分比 | 条形图 + 正确率 + 实到作答 + 未作答 + 重复提交 + 无效选项 + 空状态 + CSV 导出 |
| 悬停工具条 | 5 个按钮（名/互/弹/练/云） | 6 个按钮（新增「档」课堂数据归档） |
| 仓库地址 | 硬编码 `DSDH-Python/ISAD` | 可配置 `owner/repo`，默认空值强制填写，格式校验后拼 URL |
| 归档 | 无 | 8 文件文本归档 + `manifest.json`（逐文件 sha256）+ 串行提交 / 导出 JSON 包 |

### 修复（Fixed）

- **DB-01** 轮询定时器叠加 → 请求在弱网下堆积（改为串行 + 退避）
- **DB-02** 预览截断到 8 行，第 9 行之后的错误被静默隐藏
- **DB-03** 重复学号静默跳过，教师不知道少了几人
- **DB-04** 缺学号时伪造 `"—"+序号`，归档里出现假学号
- **DB-05** 教师口令明文写在随站点分发的 JS 里
- **DB-06** 教师身份无时限
- **DB-07** `GH_API` 指向不存在的仓库，上传必 404
- **DB-08** 每次进课堂回放历史弹幕
- **DB-12** `randHex(n)` 的参数是字节数、返回 2n 个字符，命名易误解（补注释）
- **DB-13** `unpack-archive.mjs` 第二参数语义（落盘基准目录）易误用（补使用说明）

### 移除（Removed）

- `CFG.teacherCode`（明文口令字段）及其字符串比较逻辑——**这是本次最重要的删除**，源码中不再存在任何口令明文
- `classflow.js` 中重复学号的 `return` 早退逻辑（改由 `validateImport()` 统一判定）
- 伪学号生成 `"—" + 序号`

### 未修复 / 挂起

- **DB-09**：云端 `cf_answers` 无唯一约束，同一人同一题可重复插入。统计层已按 `display_name` 只计首次并单列重复次数；DDL 层已给出 `uq_cf_answers_once` 唯一索引（`04-详细设计.md` §1.3），**需云端 DDL 权限后执行**。

### 兼容性与迁移

1. **前端**：`poll()` 的返回值从"裸 `stop()` 函数"变为控制器对象，调用方已同步更新；旧调用方式（`.stop` 属性）不再可用。
2. **云端**：`cf_danmaku / cf_questions / cf_answers` 结构未改，仅新增索引与 CHECK 约束；不执行新 DDL 时旧版前端仍可运行，但归档功能不可用（缺 `cf_session_archive`）。
3. **存储**：`localStorage` 三个键（`isad_classflow_roster_v1` / `isad_classflow_live_identity_v1` / `isad_classflow_github_repo_v1`）沿用 v1.0 命名，v1.0 的名单缓存可直接复用；身份记录新增 `verifiedAt` 字段，旧记录因缺该字段会被判为失效，需重新验证教师口令（安全考量，符合预期）。
4. **依赖**：新增对 `classflow-core.js` 的强依赖，`<script>` 顺序必须为 `core → cloud → archive → classflow`。
---

## 验证命令与结果

> 对应评分点 C 的第 2 要素「CHANGELOG 记录改动文件、改动原因、验证命令与结果」。
> 全部命令在 `05-实施成果/` 下执行，零第三方依赖；输出原文见 `08-AI交互过程证明/核验输出/`。

| 改动范围 | 验证命令 | 结果 | 输出文件 |
| --- | --- | --- | --- |
| 四个运行时脚本语法 | `node --check classflow.js`（及 cloud/core/archive） | 4/4 OK | `01-node-check.txt` |
| 名单校验 / 统计 / CSV / 脱敏 / 口令 / 点名 / 归档结构 | `node tools/test-core.mjs` | 17 tests / **17 pass** / 0 fail | `02-test-core.txt` |
| 轮询串行、退避封顶、恢复、身份 120 分钟、源码无明文 | `node tools/test-live-sync.mjs` | 8 / **8 pass** | `03-test-live-sync.txt` |
| 弹幕去重、分页追平、游标、课堂隔离 | `node tools/test-dedup.mjs` | 6 / **6 pass** | `06-test-dedup.txt` |
| 无硬编码仓库、无调试输出、无障碍样式、六按钮、字段口径 | `node tools/test-static.mjs` | 9 / **9 pass** | `07-test-static.txt` |
| 状态归一、名单序列化、姓名脱敏、种子随机、无 WebCrypto 降级 | `node tools/test-misc.mjs` | 8 / **8 pass** | `09-test-misc.txt` |
| v1.0 原有五类功能（名单/考勤/上传/弹幕/练习） | `node tools/check-regression.mjs` | 10 项 **全 PASS** | `10-regression.txt` |
| 500 行导入性能 | `node tools/bench-parse.mjs` | 中位 **3.06 ms**（阈值 1000 ms） | `08-bench-parse.txt` |
| 归档包结构 | `node tools/sample-archive.mjs` | 8 文件 / 12 学生 / 4 弹幕 / 2 题 / 25 作答 | `04-sample-archive.txt` |
| 归档可解包、可校验 | `node tools/unpack-archive.mjs "示例归档\classflow-20261211-ISAD-14.json" "示例归档"` | 7 个数据文件指纹**全通过**，0 异常 | `05-unpack-verify.txt` |

**合计**：48 条自动化用例全通过 + 10 项回归全 PASS + 4 份 CLI 输出。

---

## 过程化课堂数据入仓口径（路径 / 格式 / 字段 / 频率）

| 要素 | 口径 |
| --- | --- |
| 路径 | `课堂数据/<会话ID>/`，会话ID = `YYYYMMDD-<课堂号>-<场次序号>` |
| 格式 | 8 个纯文本文件：`manifest.json`、`README.md`、`roster.snapshot.json`、`attendance.csv`（UTF-8 BOM）、`danmaku.jsonl`（一行一条）、`questions.json`、`answers.csv`、`stats.json` |
| 字段 | 名单：`序号 / 学号指纹 / 学号后四位 / 姓名 / 专业 / 状态 / 备注 / 归档时间`；答卷：`题目ID / 题干 / 作答人 / 选项 / 判定 / 提交时间 / 是否重复提交`；统计：`选项[{label,text,count,pct}] / 作答人数 / 正确率 / 重复提交 / 无效选项` |
| 频率 | 下课时全量 1 次；课中可选每 5 分钟增量 1 次（只增不改） |
| 提交规则 | 先数据文件、后 `manifest.json`；同路径覆盖（先取 sha 再 PUT），重跑幂等 |
| 隐私 | 原始学号不落盘，只存 sha256 前 10 位 + 后四位；姓名可脱敏（`张*`）；PAT 不入库 |

详见 `04-详细设计.md` §1.5 与 `07-部署交付.md` §3。
