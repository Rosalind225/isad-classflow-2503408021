/* ===========================================================
   核心层兜底用例（补齐 NFR-10 覆盖率）
   运行：node tools/test-misc.mjs
   覆盖：normalizeStatus / buildRosterPayload / maskName /
        randHex / seedFromString / mulberry32 / archiveDir / parseOptions
   =========================================================== */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const core = require("../classflow-core.js");

test("出勤状态：六态原样保留，未知值回落为「正常」", () => {
  for (const s of core.STATUS) assert.equal(core.normalizeStatus(s), s);
  assert.equal(core.normalizeStatus("  迟到 "), "迟到", "两侧空格应被去掉");
  assert.equal(core.normalizeStatus("在教室"), "正常", "无法识别的说法不应落成非法状态");
  assert.equal(core.normalizeStatus(""), "正常");
});

test("名单序列化：专业缺省填「未填写」、序号补齐、状态归一", () => {
  const payload = core.buildRosterPayload(
    [
      { 学号: "2503408001", 姓名: "张三", 专业: "", 状态: "请假", 备注: "病假" },
      { 学号: "2503408002", 姓名: "李四", 专业: "图书馆学" }
    ],
    "信息系统分析与设计",
    "2026-12-11T10:00:00"
  );
  assert.equal(payload.课程, "信息系统分析与设计");
  assert.equal(payload.更新时间, "2026-12-11T10:00:00");
  assert.equal(payload.学生.length, 2);
  assert.equal(payload.学生[0].专业, "未填写");
  assert.equal(payload.学生[0].状态, "请假");
  assert.equal(payload.学生[1].序号, 2, "缺序号时应按位置补齐");
  assert.equal(payload.学生[1].备注, "");
});

test("姓名脱敏：可开关，保留姓氏，最多两个星号", () => {
  assert.equal(core.maskName("张三"), "张三", "默认不脱敏");
  assert.equal(core.maskName("张三", "mask"), "张*");
  assert.equal(core.maskName("欧阳锋", "mask"), "欧**");
  assert.equal(core.maskName("王", "mask"), "王*");
  assert.equal(core.maskName("", "mask"), "", "空值不补星");
});

test("随机十六进制：参数是字节数，返回 2n 个字符，且两次不同", () => {
  const a = core.randHex(8), b = core.randHex(8);
  assert.match(a, /^[0-9a-f]{16}$/, "randHex(8) 应返回 16 个十六进制字符");
  assert.equal(core.randHex().length, 32, "默认 16 字节 = 32 位十六进制");
  assert.notEqual(a, b, "两次取样不应相同");
  assert.equal(core.randHex(16).length, 32, "salt 用的 16 字节 = 32 字符");
});

test("种子随机：同种子同序列，取值落在 [0,1)", () => {
  const s1 = core.seedFromString("2026-12-11|ISAD|第1轮");
  const s2 = core.seedFromString("2026-12-11|ISAD|第1轮");
  assert.equal(s1, s2, "同字符串必须得到同种子");
  assert.notEqual(s1, core.seedFromString("2026-12-11|ISAD|第2轮"), "换轮次应换种子");

  const r1 = core.mulberry32(s1), r2 = core.mulberry32(s1);
  const seq1 = Array.from({ length: 20 }, () => r1());
  const seq2 = Array.from({ length: 20 }, () => r2());
  assert.deepEqual(seq1, seq2, "PRNG 必须可复现");
  assert.ok(seq1.every((x) => x >= 0 && x < 1), "输出必须在 [0,1) 内");
  assert.ok(new Set(seq1).size > 15, "连续 20 次不应大量重复");
});

test("点名：同种子同结果，排除已抽中者后换人", () => {
  const students = [
    { 学号: "2503408001", 姓名: "张三" },
    { 学号: "2503408002", 姓名: "李四" },
    { 学号: "2503408003", 姓名: "王五" }
  ];
  const seed = "2026-12-11|ISAD|第1轮";
  const a = core.pickStudent(students, seed);
  const b = core.pickStudent(students, seed);
  assert.deepEqual(a, b, "同一 seed 必须抽到同一人");

  const c = core.pickStudent(students, seed, [a.学号]);
  assert.notEqual(c.学号, a.学号, "被排除的人不应再抽到");

  assert.equal(core.pickStudent([], seed), null, "空名单返回 null");
  assert.equal(core.pickStudent(students, seed, students.map((s) => s.学号)), null, "抽完返回 null");
});

test("归档路径与选项解析：路径规范、坏数据不抛错", () => {
  assert.equal(core.archiveDir("20261211-ISAD-14"), "课堂数据/20261211-ISAD-14/");
  assert.deepEqual(core.parseOptions(["A", "B"]), ["A", "B"], "数组原样返回");
  assert.deepEqual(core.parseOptions('["A","B"]'), ["A", "B"], "JSON 字符串被解析");
  assert.deepEqual(core.parseOptions("{坏数据"), [], "坏 JSON 退化为空数组");
  assert.deepEqual(core.parseOptions(null), []);
});

test("兼容性：环境无 WebCrypto 时明确拒绝，恢复后正常", async () => {
  const rec = {
    v: 1, kdf: "PBKDF2-SHA256", iter: 120000,
    salt: "cec477bd2474e09054ec295808f45d4b",
    hash: "d90e08127b5adab7efbbb7fa356e5e2f22b027ad2caf48a5dcaa0e581f08bb23"
  };
  const saved = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true, writable: true });
  try {
    await assert.rejects(
      () => core.verifyTeacherCode("ISAD-ClassFlow@2026", rec),
      /WebCrypto/,
      "没有 crypto.subtle 时必须报明确错误，而不是静默放行"
    );
  } finally {
    if (saved) Object.defineProperty(globalThis, "crypto", saved);
    else delete globalThis.crypto;
  }
  assert.equal(await core.verifyTeacherCode("ISAD-ClassFlow@2026", rec), true, "环境恢复后校验应正常工作");
});