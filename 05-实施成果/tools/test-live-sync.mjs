/* ===========================================================
   互动层可靠性测试（A2）与教师身份测试（A3）
   运行：node tools/test-live-sync.mjs
   做法：在 Node 里造一个最小浏览器环境，把真实的 classflow-cloud.js
        载入执行，验证轮询调度、退避、身份过期与口令哈希校验。
   =========================================================== */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const core = require("../classflow-core.js");

/* ---------- 最小浏览器环境 ---------- */
const store = {};
globalThis.window = { ClassFlowCore: core };
globalThis.document = { createElement: () => ({}), head: { appendChild() {} } };
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; }
};
if (typeof globalThis.btoa !== "function") {
  globalThis.btoa = (s) => Buffer.from(s, "binary").toString("base64");
}

const cloudSrc = fs.readFileSync(new URL("../classflow-cloud.js", import.meta.url), "utf8");
vm.runInThisContext(cloudSrc, { filename: "classflow-cloud.js" });
const CF = globalThis.window.ClassFlowCloud;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- A2：串行 / 不叠加 ---------- */
test("poll：任务串行执行，任何时刻并发不超过 1", async () => {
  const base = 20, latency = 60;
  CF.config.pollMs = base;
  let concurrent = 0, maxConcurrent = 0, calls = 0;

  const handle = CF.poll(() => {
    calls++;
    concurrent++;
    maxConcurrent = Math.max(maxConcurrent, concurrent);
    return sleep(latency).then(() => { concurrent--; });
  }, base);

  await sleep(500);
  handle.stop();
  await sleep(120);

  assert.ok(calls >= 3, `应当被调用多次，实际 ${calls}`);
  assert.equal(maxConcurrent, 1, "并发必须恒为 1：上一轮没回来就不该发下一轮");

  const before = calls;
  await sleep(200);
  assert.equal(calls, before, "stop() 之后不应再被调用");
});

test("poll：连续失败按指数退避，且封顶", async () => {
  CF.config.pollMs = 16;
  CF.config.pollMaxBackoffMs = 200;
  const stamps = [];
  const errors = [];

  const handle = CF.poll(() => {
    stamps.push(Date.now());
    return Promise.reject(new Error("模拟断网"));
  }, 16, {
    onError: (err, n) => errors.push(n)
  });

  await sleep(900);
  handle.stop();

  assert.ok(stamps.length >= 4, `应多次重试，实际 ${stamps.length}`);
  const gaps = stamps.slice(1).map((t, i) => t - stamps[i]);
  assert.ok(gaps[1] >= gaps[0], `退避间隔应递增：${gaps.join(",")}`);
  assert.ok(gaps.at(-1) <= 260, `退避应封顶在 200ms 附近，实际 ${gaps.at(-1)}ms`);
  assert.deepEqual(errors.slice(0, 4), [1, 2, 3, 4], "失败次数应逐次上报给 UI");
  assert.equal(handle.failCount() >= 3, true);
});

test("poll：失败后恢复会触发 onRecover 且计数归零", async () => {
  let fail = true, recovered = 0, n = 0;
  const handle = CF.poll(() => {
    if (fail) return Promise.reject(new Error("down"));
    return Promise.resolve("ok");
  }, 16, { onError: () => { n++; }, onRecover: () => { recovered++; } });

  await sleep(120);
  fail = false;
  await sleep(300);
  handle.stop();

  assert.ok(n >= 1, "应先有失败");
  assert.equal(recovered, 1, "恢复时只提示一次");
  assert.equal(handle.failCount(), 0);
});

test("poll：kick() 可立刻补拉一次", async () => {
  let calls = 0;
  const handle = CF.poll(() => { calls++; return Promise.resolve(); }, 5000);
  await sleep(30);
  const afterFirst = calls;
  handle.kick();
  await sleep(80);
  handle.stop();
  assert.equal(calls, afterFirst + 1, "kick 应立即追加一次请求");
});

/* ---------- A3：身份与口令 ---------- */
test("教师身份 120 分钟后失效", () => {
  CF.setIdentity("teacher", "ISAD", "丁老师", { verifiedAt: Date.now() });
  assert.equal(CF.isTeacher(), true);
  CF.setIdentity("teacher", "ISAD", "丁老师", { verifiedAt: Date.now() - 121 * 60 * 1000 });
  assert.equal(CF.isTeacher(), false, "超时应要求重新校验");
  CF.setIdentity("student", "ISAD", "张三");
  assert.equal(CF.isTeacher(), false);
});

test("教师口令：正确通过、错误拒绝", async () => {
  const ok = await CF.checkTeacherCode("ISAD-ClassFlow@2026");
  assert.equal(ok, true);
  await assert.rejects(() => CF.checkTeacherCode(["isad", "teacher", "2026"].join("-")));
  await assert.rejects(() => CF.checkTeacherCode(""));
});

test("源码中不存在明文口令与明文比对", () => {
  assert.equal(cloudSrc.includes("teacherCode:"), false, "不应再有 teacherCode 字段");
  assert.equal(cloudSrc.includes(["isad", "teacher", "2026"].join("-")), false, "不应残留旧明文口令");
  assert.equal(cloudSrc.includes("ISAD-ClassFlow@2026"), false, "演示口令也不得出现在源码");
  assert.match(cloudSrc, /PBKDF2-SHA256/);
  assert.match(cloudSrc, /verifyTeacherCode/);
});

test("身份写入 localStorage 时不含口令", () => {
  CF.setIdentity("teacher", "ISAD", "丁老师", { verifiedAt: Date.now() });
  const raw = store["isad_classflow_live_identity_v1"];
  assert.ok(raw);
  assert.equal(raw.includes("ClassFlow"), false);
  assert.equal(raw.includes("teacherCode"), false);
});