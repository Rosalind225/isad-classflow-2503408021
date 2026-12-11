/* ===========================================================
   名单导入性能基准（对应 NFR-01：500 行 ≤ 1000 ms）
   运行：node tools/bench-parse.mjs
   做法：生成 500 行 × 6 列的 CSV 文本 → 按分隔符切分（与
        classflow.js:parseRosterText 相同的切分口径）→ 调用真实的
        core.validateImport()，重复 10 轮取中位数。
   说明：parseRosterText() 在 classflow.js 内为闭包、依赖 DOM，未导出；
        这里用同一口径的切分复现其输出结构，被测对象仍是真实的
        validateImport()。
   =========================================================== */
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";

const require = createRequire(import.meta.url);
const core = require("../classflow-core.js");

const N = 500;
const HEADER = ["学号", "姓名", "专业", "班级", "年级", "备注"];

function buildCsv(n) {
  const lines = [HEADER.join(",")];
  for (let i = 1; i <= n; i++) {
    const sid = "2503408" + String(i).padStart(3, "0");
    lines.push([sid, "学生" + i, "信息资源管理", "信管2班", "2025", ""].join(","));
  }
  return lines.join("\n");
}

function parseLike(csv) {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  const rows = lines.map((l) => l.split(",").map((c) => c.trim()));
  return { rows: rows.slice(1), header: rows[0], hasHeader: true, lineBase: 2 };
}

const csv = buildCsv(N);
const mapping = { 学号: 0, 姓名: 1, 专业: 2, 班级: 3, 年级: 4, 备注: 5 };

const times = [];
let last;
for (let i = 0; i < 10; i++) {
  const t0 = performance.now();
  const parsed = parseLike(csv);
  last = core.validateImport(parsed, mapping, []);
  times.push(performance.now() - t0);
}

times.sort((a, b) => a - b);
const med = times[Math.floor(times.length / 2)];
const fmt = (x) => x.toFixed(2) + " ms";

console.log("# 名单导入性能基准（NFR-01）");
console.log("运行时间：" + new Date().toISOString().replace("T", " ").slice(0, 19));
console.log("Node：" + process.version);
console.log("样本：" + N + " 行 × " + HEADER.length + " 列，重复 10 轮");
console.log("");
console.log("最快：" + fmt(times[0]));
console.log("中位：" + fmt(med));
console.log("最慢：" + fmt(times.at(-1)));
console.log("");
console.log("校验结果：成功 " + last.summary.ok + " 行 / 跳过 " + last.summary.skipped +
  " 行 / 重复 " + last.summary.duplicate + " / 非法学号 " + last.summary.invalidId +
  " / 缺姓名 " + last.summary.missingName + " / 专业缺省 " + last.summary.missingMajor);
console.log("判定（NFR-01 阈值 1000 ms）：" + (med <= 1000 ? "通过" : "不通过"));