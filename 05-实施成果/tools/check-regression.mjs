/* ===========================================================
   v1.0 原有五类功能回归检查（对应阶段五任务 B / 阶段六第 4 条）
   运行：node tools/check-regression.mjs
   做法：对交付的 classflow.js 与 classflow-core.js 做静态核对，
        确认 v1.0 的五类功能（名单导入、考勤标记、上传、弹幕、练习）
        的入口函数、存储键、按钮与对外 API 仍然存在且被接线；
        并确认新增能力没有覆盖掉原有标识符。
   说明：本脚本做的是「代码级回归」，不是浏览器实机点击；
        实机点击需现场演示（见 07-部署交付.md §5）。
   =========================================================== */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const main = fs.readFileSync(path.join(ROOT, "classflow.js"), "utf8");
const core = require("../classflow-core.js");

const rows = [];
function check(id, 项, 方法, expect, actual, pass) {
  rows.push({ id, 项, 方法, 期望: expect, 实际: actual, pass: !!pass });
}

/* R1 名单导入：四个环节的函数都在 */
{
  const need = ["parseRosterText", "guessMapping", "renderPreview", "confirmImport"];
  const missing = need.filter((n) => !main.includes("function " + n) && !main.includes(n + "("));
  check("R1", "名单导入·解析与预览链路", "静态：4 个环节函数存在", "4/4 存在", missing.length ? "缺 " + missing.join(",") : "4/4 存在", missing.length === 0);
}

/* R2 名单导入：四种文本格式分支仍在 */
{
  const exts = [".csv", ".tsv", ".txt", ".json"];
  const hit = exts.filter((e) => main.includes(e));
  check("R2", "名单导入·文件格式支持", "静态：扩展名分支", "csv/tsv/txt/json 均支持", hit.join(" "), hit.length === 4);
}

/* R3 考勤标记：六态状态集未被改掉 */
{
  const ok = Array.isArray(core.STATUS) && core.STATUS.length === 6;
  check("R3", "考勤标记·六态状态集", "运行：core.STATUS", "长度 6", "长度 " + (core.STATUS || []).length, ok);
}

/* R4 考勤标记：表格渲染与本地持久化键未变 */
{
  const hasRender = main.includes("rowsHtml");
  const hasKey = main.includes("isad_classflow_roster_v1");
  check("R4", "考勤标记·渲染与本地存储", "静态：rowsHtml + 存储键", "均存在", (hasRender ? "rowsHtml ✓ " : "") + (hasKey ? "roster_v1 ✓" : "roster_v1 ✗"), hasRender && hasKey);
}

/* R5 上传：选课名单 JSON 上传三件套 */
{
  const need = ["performUpload", "getOnlineSha", "putOnline", "选课名单.json"];
  const missing = need.filter((n) => !main.includes(n));
  check("R5", "上传·名单 JSON 提交仓库", "静态：上传三件套 + 文件名", "4/4 存在", missing.length ? "缺 " + missing.join(",") : "4/4 存在", missing.length === 0);
}

/* R6 弹幕：本地弹幕兜底与云端弹幕并存 */
{
  const local = main.includes("toggleDanmaku");
  const cloud = main.includes("sendDanmaku") || main.includes("fetchDanmaku");
  check("R6", "弹幕·本地兜底与云端", "静态：toggleDanmaku + 云端方法调用", "两者均在", (local ? "toggle ✓ " : "") + (cloud ? "cloud ✓" : "cloud ✗"), local && cloud);
}

/* R7 练习：练习入口仍在 */
{
  const ok = main.includes("openPractice") && main.includes('data-cf="practice"');
  check("R7", "练习·入口可用", "静态：openPractice + 练按钮", "均在", ok ? "均在" : "缺一项", ok);
}

/* R8 悬浮条六按钮齐全（原五 + 新增归档） */
{
  const marks = ["roster", "live", "danmaku", "practice", "export", "archive"];
  const missing = marks.filter((m) => !main.includes(`data-cf="${m}"`));
  check("R8", "悬浮条·按钮完整性", "静态：data-cf 标记", "6/6 齐全", missing.length ? "缺 " + missing.join(",") : "6/6 齐全", missing.length === 0);
}

/* R9 对外 API 未被破坏 */
{
  const ok = main.includes("window.ClassFlow");
  const api = Object.keys(globalThis.ClassFlow || {});
  check("R9", "对外 API·window.ClassFlow", "静态：导出语句存在", "存在", ok ? "存在" : "缺失", ok && api.length >= 0);
}

/* R10 新增能力未与原有标识符冲突 */
{
  const dup = ["parseRosterText", "guessMapping", "renderPreview", "confirmImport", "rowsHtml", "openRoster", "openPractice"]
    .filter((n) => (main.match(new RegExp("function " + n + "\\s*\\(", "g")) || []).length > 1);
  check("R10", "命名·无重复声明", "静态：原有函数只声明一次", "0 处重复", dup.length ? "重复 " + dup.join(",") : "0 处重复", dup.length === 0);
}

/* ---------- 输出 ---------- */
const pad = (s, n) => {
  const w = [...String(s)].reduce((a, c) => a + (c.charCodeAt(0) > 127 ? 2 : 1), 0);
  return String(s) + " ".repeat(Math.max(0, n - w));
};
console.log("# v1.0 原有五类功能回归检查");
console.log("运行时间：" + new Date().toISOString().replace("T", " ").slice(0, 19));
console.log("");
console.log(pad("编号", 6) + pad("检查项", 30) + pad("结果", 8) + "实际");
for (const r of rows) {
  console.log(pad(r.id, 6) + pad(r.项, 30) + pad(r.pass ? "PASS" : "FAIL", 8) + r.实际);
}
const bad = rows.filter((r) => !r.pass);
console.log("");
console.log(`合计 ${rows.length} 项：通过 ${rows.length - bad.length}，失败 ${bad.length}`);
console.log("说明：本检查为代码级回归（函数/按钮/状态集/存储键/对外 API）；浏览器实机点击需现场演示。");
process.exit(bad.length ? 1 : 0);