/* ===========================================================
   ClassFlow Core 自动化测试（Node ≥ 18，零依赖）
   运行：node tools/test-core.mjs
   覆盖：学号校验 / 导入校验 / 答题统计 / CSV / 脱敏 / 教师口令 /
        课堂码 / 可复现点名 / 归档文件结构
   =========================================================== */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";

const require = createRequire(import.meta.url);
const core = require("../classflow-core.js");
const pkg = core.VERSION;

/* ---------- 1. SHA-256 与 Node 内置实现一致 ---------- */
test("sha256Hex 与 node:crypto 结果一致", () => {
  const samples = ["", "abc", "信息系统分析与设计", "ClassFlow v1.1 🚀", "a".repeat(1000)];
  for (const s of samples) {
    const expect = createHash("sha256").update(s, "utf8").digest("hex");
    assert.equal(core.sha256Hex(s), expect, `不匹配：${s.slice(0, 12)}`);
  }
});

/* ---------- 2. 学号格式校验 ---------- */
test("学号必须是 8–12 位数字", () => {
  assert.equal(core.isStudentIdValid("2503408001"), true);
  assert.equal(core.isStudentIdValid("25034080"), true, "8 位应通过");
  assert.equal(core.isStudentIdValid("250340800123"), true, "12 位应通过");
  assert.equal(core.isStudentIdValid("2503408"), false, "7 位应拒绝");
  assert.equal(core.isStudentIdValid("2503408001234"), false, "13 位应拒绝");
  assert.equal(core.isStudentIdValid("25034O8001"), false, "含字母 O 应拒绝");
  assert.equal(core.isStudentIdValid(""), false);
});

test("全角数字与空格被归一化后仍可识别", () => {
  const raw = "２５０３４０８００１";
  assert.equal(core.normalizeStudentId(raw), "2503408001");
  assert.equal(core.isStudentIdValid(" 2503 4080 01 "), true);
});

/* ---------- 3. 名单导入：重复 / 非法 / 专业缺省 ---------- */
function parsedOf(rows, lineBase = 2) {
  return { rows, hasHeader: true, lineBase };
}

test("导入校验：重复学号、非法学号、专业缺省、成功/跳过汇总", () => {
  const rows = [
    ["1", "2503408001", "张三", "信息资源管理", "", ""],
    ["2", "2503408001", "张三丰", "信息资源管理", "", ""],   // 同文件重复
    ["3", "25034O8002", "李四", "图书馆学", "", ""],         // 非法学号
    ["4", "2503408003", "王五", "", "", ""],                 // 专业为空
    ["5", "", "赵六", "档案学", "", ""],                     // 学号为空
    ["6", "2503408004", "", "档案学", "", ""]                // 姓名为空
  ];
  const mapping = { 序号: 0, 学号: 1, 姓名: 2, 专业: 3, 状态: 4, 备注: 5 };
  const r = core.validateImport(parsedOf(rows), mapping, []);
  assert.equal(r.summary.total, 6);
  assert.equal(r.summary.ok, 2, "仅张三、王五可导入");
  assert.equal(r.summary.skipped, 4);
  assert.equal(r.summary.duplicate, 1);
  assert.equal(r.summary.invalidId, 1);
  assert.equal(r.summary.missingName, 1);
  assert.equal(r.summary.missingMajor, 1);

  const wang = r.rows.find((x) => x.姓名 === "王五");
  assert.equal(wang.专业, "未填写", "专业为空必须填「未填写」");
  assert.equal(wang.majorDefaulted, true);
  assert.equal(wang.序号, 2, "导入成功后重新编号");

  const dup = r.rows.find((x) => x.姓名 === "张三丰");
  assert.equal(dup.errors[0].code, "DUPLICATE_ID");
  assert.match(dup.errors[0].message, /第 2 行/, "重复提示需带上首次出现的行号");
  assert.equal(dup.line, 3, "行号需按原始表格行号计算（含表头行）");

  const bad = r.rows.find((x) => x.姓名 === "李四");
  assert.equal(bad.errors[0].code, "INVALID_ID");
  assert.match(bad.errors[0].message, /8–12 位数字/);

  const students = core.toStudents(r);
  assert.deepEqual(students.map((s) => s.学号), ["2503408001", "2503408003"]);
});

test("导入校验：追加模式与已存在名单去重", () => {
  const existing = [{ 学号: "2503408001", 姓名: "张三" }];
  const rows = [["1", "2503408001", "张三", "信息资源管理"], ["2", "2503408009", "孙七", "信息资源管理"]];
  const mapping = { 序号: 0, 学号: 1, 姓名: 2, 专业: 3 };
  const r = core.validateImport(parsedOf(rows), mapping, existing);
  assert.equal(r.summary.ok, 1);
  assert.equal(r.summary.duplicate, 1);
  assert.match(r.rows[0].errors[0].message, /已导入名单/);
});

test("导入校验：空行不计入跳过原因统计", () => {
  const rows = [["1", "2503408001", "张三", "信息资源管理"], ["", "", "", ""]];
  const r = core.validateImport(parsedOf(rows), { 学号: 1, 姓名: 2, 专业: 3 }, []);
  assert.equal(r.summary.ok, 1);
  assert.equal(r.summary.skipped, 1);
  assert.equal(r.problems.at(-1).code, "EMPTY_ROW");
});

/* ---------- 4. 答题统计 ---------- */
const answers = [
  { id: 1, display_name: "张三", choice: 1, created_at: "2026-12-11T10:00:00" },
  { id: 2, display_name: "李四", choice: 1, created_at: "2026-12-11T10:00:03" },
  { id: 3, display_name: "王五", choice: 2, created_at: "2026-12-11T10:00:05" },
  { id: 4, display_name: "张三", choice: 0, created_at: "2026-12-11T10:00:09" }, // 重复提交，不计
  { id: 5, display_name: "赵六", choice: 7, created_at: "2026-12-11T10:00:11" }  // 非法选项
];

test("答题统计：各选项人数与占比、正确率、重复与无效", () => {
  const s = core.computeStats(answers, ["甲", "乙", "丙", "丁"], 1, 40);
  assert.equal(s.total, 5);
  assert.equal(s.counted, 3, "重复与非法不计入有效作答");
  assert.equal(s.duplicate, 1);
  assert.equal(s.invalid, 1);
  assert.equal(s.students, 3);
  assert.equal(s.options[0].count, 0);
  assert.equal(s.options[1].count, 2);
  assert.equal(s.options[2].count, 1);
  assert.equal(s.options[1].pct, 66.7, "占比保留一位小数");
  assert.equal(s.correctCount, 2);
  assert.equal(s.correctRate, 66.7);
  assert.equal(s.answerLabel, "B");
  assert.equal(s.absent, 37, "未作答人数 = 名单人数 - 实到作答人数");
  assert.equal(s.duplicates[0].display_name, "张三");
  assert.equal(s.duplicates[0].times, 2);
});

test("答题统计：无作答时返回空状态而不是报错", () => {
  const s = core.computeStats([], ["甲", "乙"], 0, 12);
  assert.equal(s.isEmpty, true);
  assert.equal(s.counted, 0);
  assert.equal(s.correctRate, 0);
  assert.equal(s.options.length, 2);
});

/* ---------- 5. CSV 导出 ---------- */
test("CSV：BOM、逗号与引号转义", () => {
  const csv = core.toCsv(["题干", "备注"], [['下列, 哪项是"产出"', "含,逗号"]]);
  assert.equal(csv.charCodeAt(0), 0xfeff, "首字符应为 UTF-8 BOM");
  assert.match(csv, /"下列, 哪项是""产出"""/);
  assert.match(csv, /"含,逗号"/);
});

test("CSV：统计表头与合计行", () => {
  const s = core.computeStats(answers, ["甲", "乙", "丙", "丁"], 1, 40);
  const csv = core.statsToCsv({ id: 9, stem: "需求分析的核心产出" }, s);
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0].replace(/^\ufeff/, ""), "题目ID,题干,选项,选项内容,人数,占比(%),是否正确答案,作答人数,正确人数,正确率(%),重复提交,无效选项");
  assert.equal(lines.length, 1 + 4 + 1, "表头 + 4 个选项 + 合计");
  assert.ok(lines.at(-1).startsWith(",,合计,,3,100"), "合计行应含合计人数与 100%");
});

/* ---------- 6. 学号脱敏 ---------- */
test("学号脱敏：不可还原、可复算", () => {
  const a = core.maskStudentId("2503408001", "salt-A");
  assert.equal(a.sid_hash.length, 10);
  assert.equal(a.sid_tail4, "8001");
  assert.doesNotMatch(a.sid_hash, /2503408001/);
  const b = core.maskStudentId("2503408001", "salt-A");
  assert.deepEqual(a, b, "同 salt 必须可复算");
  const c = core.maskStudentId("2503408001", "salt-B");
  assert.notEqual(a.sid_hash, c.sid_hash, "换 salt 指纹应变化");
});

/* ---------- 7. 教师口令（PBKDF2） ---------- */
test("教师口令：哈希校验通过 / 拒绝 / 源码无明文", async () => {
  const rec = await core.makeTeacherRecord("ClassFlow#2026", "00112233445566778899aabbccddeeff");
  assert.equal(rec.kdf, "PBKDF2-SHA256");
  assert.equal(rec.iter, 120000);
  assert.equal(rec.hash.length, 64);
  assert.notEqual(rec.hash, "ClassFlow#2026");
  assert.equal(await core.verifyTeacherCode("ClassFlow#2026", rec), true);
  assert.equal(await core.verifyTeacherCode("ClassFlow#2027", rec), false);
  assert.equal(await core.verifyTeacherCode(" ClassFlow#2026 ", rec), true, "首尾空格应容错");
  assert.equal(await core.verifyTeacherCode("", rec), false);
});

/* ---------- 8. 一次性课堂码 ---------- */
test("课堂码：有效 / 过期 / 错误", () => {
  const code = core.makeClassCode();
  assert.match(code, /^\d{6}$/);
  const salt = "s1";
  const rec = { salt, hash: core.hashClassCode(code, salt), expireAt: 1000 };
  assert.deepEqual(core.verifyClassCode(code, rec, 999), { ok: true, reason: "OK" });
  assert.equal(core.verifyClassCode(code, rec, 1001).reason, "EXPIRED");
  assert.equal(core.verifyClassCode("000000", rec, 999).reason, "MISMATCH");
  assert.equal(core.verifyClassCode(code, null, 999).reason, "NO_CODE");
});

/* ---------- 9. 可复现随机点名 ---------- */
test("随机点名：同一 seed 结果可复现", () => {
  const students = Array.from({ length: 45 }, (_, i) => ({ 学号: "25034080" + String(i + 1).padStart(2, "0"), 姓名: "S" + i }));
  const seed = "2026-12-11|ISAD|第1轮";
  const a = core.pickStudent(students, seed);
  const b = core.pickStudent(students, seed);
  assert.equal(a.学号, b.学号, "同 seed 必须抽到同一人");
  const order1 = core.pickOrder(students, seed).slice(0, 5).map((s) => s.学号).join(",");
  const order2 = core.pickOrder(students, seed).slice(0, 5).map((s) => s.学号).join(",");
  assert.equal(order1, order2, "点名顺序也必须可复现");
  const other = core.pickOrder(students, "2026-12-11|ISAD|第2轮").slice(0, 5).map((s) => s.学号).join(",");
  assert.notEqual(order1, other, "换轮次应得到不同顺序");
});

test("随机点名：排除已抽中者后不会重复", () => {
  const students = [{ 学号: "2503408001", 姓名: "A" }, { 学号: "2503408002", 姓名: "B" }];
  const p = core.pickStudent(students, "seed", ["2503408001"]);
  assert.equal(p.学号, "2503408002");
});

/* ---------- 10. 归档文件结构 ---------- */
test("归档：文件齐全、字段口径正确、不含原始学号", () => {
  const students = [
    { 序号: 1, 学号: "2503408001", 姓名: "张三", 专业: "信息资源管理", 状态: "正常", 备注: "" },
    { 序号: 2, 学号: "2503408002", 姓名: "李四", 专业: "", 状态: "缺勤", 备注: "病假" }
  ];
  const danmaku = [
    { id: 11, room: "ISAD", content: "这题选 B", nickname: "张三", visible: true, created_at: "2026-12-11T09:00:00" },
    { id: 12, room: "ISAD", content: "同意", nickname: "李四", visible: false, created_at: "2026-12-11T09:00:02" }
  ];
  const questions = [{ id: 3, stem: "需求分析的核心产出？", options: ["需求规格说明书", "项目计划", "测试报告", "用户手册"], answer_index: 0, created_at: "2026-12-11T09:01:00" }];
  const answersRows = [
    { id: 21, question_id: 3, display_name: "张三", choice: 0, created_at: "2026-12-11T09:02:00" },
    { id: 22, question_id: 3, display_name: "李四", choice: 1, created_at: "2026-12-11T09:02:30" },
    { id: 23, question_id: 3, display_name: "张三", choice: 3, created_at: "2026-12-11T09:02:40" }
  ];
  const arc = core.buildArchive({
    now: "2026-12-11T17:30:00", room: "ISAD", sessionNo: 1, students, danmaku, questions,
    answers: answersRows, privacy: { salt: "unit-test-salt" }
  });

  const names = Object.keys(arc.files).sort();
  assert.deepEqual(names, ["README.md", "answers.csv", "attendance.csv", "danmaku.jsonl", "manifest.json", "questions.json", "roster.snapshot.json", "stats.json"]);

  const all = Object.values(arc.files).join("\n");
  assert.equal(all.includes("2503408001"), false, "归档内容不得出现原始学号");
  assert.match(all, /学号指纹/);

  const roster = JSON.parse(arc.files["roster.snapshot.json"]);
  assert.equal(roster.学生.length, 2);
  assert.equal(roster.学生[1].专业, "未填写");
  assert.equal(roster.学生[1].状态, "缺勤");
  assert.equal(roster.学生[0].学号指纹.length, 10);

  const manifest = JSON.parse(arc.files["manifest.json"]);
  assert.equal(manifest.schemaVersion, "1.0");
  assert.equal(manifest.counts.学生, 2);
  assert.equal(manifest.counts.弹幕, 2);
  assert.equal(manifest.counts.题目, 1);
  assert.equal(manifest.counts.作答, 3);
  assert.equal(manifest.counts.考勤.缺勤, 1);

  const dm = arc.files["danmaku.jsonl"].trim().split("\n");
  assert.equal(dm.length, 2, "JSONL 一行一条");
  assert.equal(JSON.parse(dm[1]).visible, false);

  const ans = arc.files["answers.csv"].trim().split("\r\n");
  assert.equal(ans.length, 1 + 3);
  assert.match(ans.at(-1), /是$/, "第三次提交应标记为重复");

  const q = JSON.parse(arc.files["questions.json"])[0];
  assert.equal(q.stats.correctRate, 50, "2 人有效作答、1 人答对 → 50%");
  assert.equal(q.stats.duplicate, 1);

  const stats = JSON.parse(arc.files["stats.json"]);
  assert.equal(stats.题目.length, 1);

  for (const f of manifest.files) {
    const content = f.path === "manifest.json" ? null : arc.files[f.path];
    if (content == null) continue;
    assert.equal(core.sha256Hex(content), f.sha256, `${f.path} 指纹应可复算`);
    assert.equal(f.bytes, Buffer.byteLength(content, "utf8"));
  }
});

test("Core 版本号可读", () => {
  assert.match(pkg, /^1\.\d+\.\d+$/);
});