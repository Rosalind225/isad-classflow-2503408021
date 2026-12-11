/* ===========================================================
   生成一份「示例课堂」归档包（用于验收归档格式，数据全为虚构）
   用法：node tools/sample-archive.mjs
   产出：示例归档/classflow-20261211-ISAD-14.json
        再执行 node tools/unpack-archive.mjs "示例归档/classflow-20261211-ISAD-14.json" 示例归档
   =========================================================== */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const core = require("../classflow-core.js");
const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, "..", "示例归档");
fs.mkdirSync(outDir, { recursive: true });

const names = ["张三", "李四", "王五", "赵六", "孙七", "周八", "吴九", "郑十", "冯一", "陈二", "褚三", "卫四"];
const students = names.map((name, i) => ({
  序号: i + 1,
  学号: "25034080" + String(i + 1).padStart(2, "0"),
  姓名: name,
  专业: i % 4 === 0 ? "" : ["信息资源管理", "图书馆学", "档案学"][i % 3],
  状态: i === 3 ? "缺勤" : (i === 6 ? "请假" : (i === 9 ? "迟到" : "正常")),
  备注: i === 3 ? "病假已报备" : ""
}));

const danmaku = [
  { id: 101, content: "老师，需求分析阶段的产出是 SRS 吗？", nickname: "张三", visible: true, created_at: "2026-12-11T08:05:12" },
  { id: 102, content: "这题我选 A", nickname: "李四", visible: true, created_at: "2026-12-11T08:06:02" },
  { id: 103, content: "同上，选 A", nickname: "王五", visible: true, created_at: "2026-12-11T08:06:09" },
  { id: 104, content: "广告：加微信领资料", nickname: "路人甲", visible: false, created_at: "2026-12-11T08:06:31" }
];

const questions = [
  { id: 1, stem: "需求分析阶段的核心产出是什么？", options: ["需求规格说明书", "项目计划", "测试报告", "用户手册"], answer_index: 0, explanation: "SRS 是需求分析阶段的标志性产出。", created_at: "2026-12-11T08:07:00" },
  { id: 2, stem: "下列哪一项属于非功能需求？", options: ["学生发弹幕", "教师发布题目", "500 行名单解析耗时 ≤ 1 秒", "导出选课名单"], answer_index: 2, explanation: "性能指标属于非功能需求。", created_at: "2026-12-11T08:12:00" }
];

const picks1 = [0, 0, 0, 1, 0, 2, 0, 0, 1, 0, 3, 0];
const picks2 = [2, 2, 0, 2, 2, 2, 1, 2, 2, 2, 2, 3];
const answers = [];
let aid = 1001;
for (let i = 0; i < names.length; i++) {
  answers.push({ id: ++aid, question_id: 1, display_name: names[i], choice: picks1[i], created_at: "2026-12-11T08:07:" + String(10 + i).padStart(2, "0") });
  answers.push({ id: ++aid, question_id: 2, display_name: names[i], choice: picks2[i], created_at: "2026-12-11T08:12:" + String(10 + i).padStart(2, "0") });
}
answers.push({ id: ++aid, question_id: 1, display_name: "张三", choice: 3, created_at: "2026-12-11T08:08:40" });

const bundle = core.buildArchive({
  now: "2026-12-11T08:40:00",
  room: "ISAD",
  sessionNo: 14,
  label: "第14次课",
  teacher: "丁老师",
  openedAt: "2026-12-11T08:00:00",
  students,
  danmaku,
  questions,
  answers,
  privacy: { nameMask: false, salt: "isad-ISAD" }
});

const pack = {
  kind: "cf-archive-bundle",
  schemaVersion: core.SCHEMA_VERSION,
  sessionId: bundle.sessionId,
  createdAt: new Date().toISOString(),
  manifest: bundle.manifest,
  files: bundle.files
};
const file = path.join(outDir, "classflow-" + bundle.sessionId + ".json");
fs.writeFileSync(file, JSON.stringify(pack, null, 2), "utf8");

console.log("已生成示例归档包：" + file);
console.log("会话 ID：" + bundle.sessionId);
console.log("文件数：" + Object.keys(bundle.files).length + " → " + Object.keys(bundle.files).join(", "));
console.log("统计：学生 " + bundle.manifest.counts.学生 + " / 弹幕 " + bundle.manifest.counts.弹幕 +
  " / 题目 " + bundle.manifest.counts.题目 + " / 作答 " + bundle.manifest.counts.作答);
const q1 = JSON.parse(bundle.files["questions.json"])[0];
console.log("第 1 题正确率：" + q1.stats.correctRate + "%（有效 " + q1.stats.counted + " 人，重复提交 " + q1.stats.duplicate + " 次）");