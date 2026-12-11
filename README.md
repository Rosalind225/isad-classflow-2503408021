# ClassFlow v1.1 · 课堂互动与过程数据入仓

《信息系统分析与设计》期末上机考试作品。基线是课程组发放的 **ClassFlow v1.0**（`classflow.js` 1143 行 + `classflow-cloud.js` 208 行 + 样式），本作品在其上做了 **5 项优化**，并补齐七阶段过程文档与可复现测试。

- 学号：`2503408XX` ← **需替换为本人学号**
- 姓名：`<姓名>` ← **需替换**
- 班级：信息资源管理（大二）
- 日期：2026-12-11

> 仓库名建议改为 `isad-classflow-<学号>`；GitHub Issue 标题按题目要求写成 `[期末上机] <学号>-<姓名>`。

---

## 做了什么

| # | 优化项 | 一句话 | 基线的问题 |
| --- | --- | --- | --- |
| A1 | 名单导入校验 | 逐行校验并给出「第几行、为什么错」，重复学号不再静默跳过 | 重复学号 `return` 跳过、缺学号伪造 `"—序号"`、预览只显示 8 行 |
| A2 | 互动同步加固 | 轮询改串行 + 指数退避 + id 去重 + 分页追平 | `setInterval` 裸轮询，弱网下请求叠加；进课堂回放历史 |
| A3 | 教师身份安全 | 明文口令换成 PBKDF2 哈希 + 120 分钟会话 | `teacherCode = "isad-teacher-2026"` 明文可读 |
| A4 | 答题统计与导出 | 正确率/未作答/重复/无效 + CSV（BOM、合计行） | 只算 4 个桶的人数和百分比 |
| A5 | 课堂数据归档入仓 | 名单/考勤/弹幕/题目/答卷/统计落成 8 个文本文件 + sha256 清单 | 数据只在临时表里，课后无痕 |

另加：可复现随机点名（公开种子，可事后复核）、**48 条**零依赖自动化用例。

---

## 目录结构

```
.
├── 01-规划与可行性.md     # D1  痛点（带函数名与行号）、MoSCoW、四维可行性、风险、里程碑
├── 02-需求分析.md         # D2  用例图、6 条用户故事 + AC、FR-01~19、NFR-01~10、追踪矩阵
├── 03-总体设计.md         # D3  五部分架构图与信任边界、模块 I/O、3 个技术选型论证、22 个接口
├── 04-详细设计.md         # D4  ER 图、DDL（PK/FK/UNIQUE/CHECK/索引）、归档规范、2 张时序图、线框稿、状态图、威胁模型
├── 05-实施成果/           # D5  4 个 JS + 1 个 CSS + tools/ + 示例归档/
├── 06-测试报告.md         # D6  TC-01~20、48 条用例结果、NFR 验证、13 条缺陷、限制说明
├── 07-部署交付.md         # D7  交付清单、3 种部署方式、云端初始化、现场验证表、FAQ、回滚
├── 08-AI交互过程证明.md   # D8  AI 使用记录、3 个关键判断、4 条错误拦截、可复现性
└── 08-AI交互过程证明/     #      对话原始记录 + 10 份运行输出
```

---

## 快速开始

**只跑测试（不需要浏览器）**

```powershell
cd 05-实施成果
node tools/test-core.mjs
node tools/test-live-sync.mjs
node tools/test-dedup.mjs
node tools/test-static.mjs
node tools/test-misc.mjs
```

预期：`pass 17 / 8 / 6 / 9 / 7`，`fail 0`。

**看界面（离线演示台）**

```powershell
cd 05-实施成果
python -m http.server 8080
```

浏览器打开 `http://localhost:8080/tools/demo.html`，按钮 b1–b6 依次演示：名单预览、答题统计、随机点名、归档预览、断网降级、恢复。

**挂到教学站点**

```html
<link rel="stylesheet" href="classflow-addon.css">
<script src="classflow-core.js"></script>
<script src="classflow-cloud.js"></script>
<script src="classflow-archive.js"></script>
<script src="classflow.js"></script>
```

顺序不能颠倒（`core` 必须先于其余三个）。

---

## 演示口令与仓库

- 演示用教师口令：`ISAD-ClassFlow@2026`（源码里只有 PBKDF2 记录；正式使用前请按 `07-部署交付.md` §4.3 更换）
- GitHub 仓库地址在界面里填 `owner/repo`，**默认空值**，防止误写课程生产仓库；PAT 只存 `sessionStorage`

---

## 已知限制（如实写明）

1. **没有任何界面截图**——本机内置浏览器自动化不可用（`DEADLINE_EXCEEDED` / `TASK_TIMEOUT`），验证证据是控制台输出与静态断言。演示时请现场录屏或截图。
2. **未写入真实云端生产表**（考试要求禁止），互动层用内存 Mock 验证；"云端 RLS 是否真拦住学生读答案列"只有设计依据，无实测。
3. **未真实推送 GitHub**，只验证了「导出 JSON → 本地解包 → 逐文件 sha256」。
4. **覆盖率非插桩**：函数级 28/28，分支级未实测（`06-测试报告.md` §5 已标"部分"）。
5. 学号、姓名、现场验证记录均为占位，需本人填写（`07-部署交付.md` §5）。