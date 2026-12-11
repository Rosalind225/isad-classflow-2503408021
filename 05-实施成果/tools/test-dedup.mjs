/* ===========================================================
   弹幕同步：去重与追平测试（对应 FR-06 / TC-07）
   运行：node tools/test-dedup.mjs
   做法：把真实的 classflow-cloud.js 载入 Node，用 MockCloud 内存库
        代替线上云端，验证「按 id 去重」「一页取满继续追平」
        「游标只增不减」「课堂隔离」四件事。
   说明：classflow.js 里的 pumpDanmaku() 是闭包、依赖 DOM，未导出；
        本文件用同一套分页策略（PAGE=50、guard<10）驱动
        cloud.fetchDanmaku()，验证它所依赖的底层行为。
   =========================================================== */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const core = require("../classflow-core.js");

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

vm.runInThisContext(fs.readFileSync(new URL("./mock-cloud-sdk.js", import.meta.url), "utf8"), {
  filename: "mock-cloud-sdk.js"
});
vm.runInThisContext(fs.readFileSync(new URL("../classflow-cloud.js", import.meta.url), "utf8"), {
  filename: "classflow-cloud.js"
});

const CF = globalThis.window.ClassFlowCloud;
const MC = globalThis.window.MockCloud;
MC.latency(0);
CF.config.pollMs = 20;

const PAGE = 50;
const GUARD_MAX = 10;

/* 与 classflow.js:pumpDanmaku 相同的分页追平策略 */
async function pump(state, onRows) {
  let guard = 0, pages = 0;
  for (;;) {
    guard++; pages++;
    const rows = await CF.fetchDanmaku(state.last, PAGE);
    onRows(rows);
    rows.forEach((r) => { state.last = Math.max(state.last, Number(r.id)); });
    if (rows.length >= PAGE && guard < GUARD_MAX) continue;
    return pages;
  }
}

test("追平：172 条弹幕按 50/页取 4 次，游标推进到最大 id", async () => {
  MC.reset();
  CF.setIdentity("student", "ISAD", "张三");
  for (let i = 0; i < 172; i++) await CF.sendDanmaku("第" + i + "条");

  const state = { last: 0 };
  const got = [];
  const pages = await pump(state, (rows) => got.push(...rows.map((r) => r.id)));

  assert.equal(pages, 4, "50+50+50+22 应为 4 页");
  assert.equal(got.length, 172, "不能漏也不能重");
  assert.equal(new Set(got).size, 172, "返回集合内不得有重复 id");
  assert.equal(state.last, Math.max(...got), "游标必须停在最大 id");
});

test("追平：空课堂只请求一次就收手，不空转", async () => {
  MC.reset();
  CF.setIdentity("student", "ISAD", "张三");
  const state = { last: 0 };
  const pages = await pump(state, () => {});
  assert.equal(pages, 1, "没有数据时不应继续翻页");
  assert.equal(state.last, 0, "游标保持 0");
});

test("去重：同一 id 第二次加入返回 false，且不撑大集合", () => {
  const d = core.createDedup(800);
  assert.equal(d.add(101), true);
  assert.equal(d.add(101), false, "重复 id 应被拦下");
  assert.equal(d.has(101), true);
  assert.equal(d.size(), 1);
});

test("去重：容量 800，超出后淘汰最旧、最近消息仍命中", () => {
  const d = core.createDedup(800);
  for (let i = 1; i <= 900; i++) d.add(i);
  assert.equal(d.size(), 800, "容量上限生效");
  assert.equal(d.has(1), false, "最旧的已淘汰");
  assert.equal(d.has(101), true, "窗口内仍可见");
  assert.equal(d.has(900), true, "最新的一定在");
});

test("游标只增不减：乱序返回时仍取最大值，不会倒退重放", async () => {
  MC.reset();
  CF.setIdentity("student", "ISAD", "张三");
  for (let i = 0; i < 6; i++) await CF.sendDanmaku("m" + i);

  const state = { last: 0 };
  await pump(state, () => {});
  const before = state.last;
  /* 模拟一次乱序（例如服务端返回顺序抖动）：手动倒着取一遍不应影响游标 */
  const rows = await CF.fetchDanmaku(before - 3, 10);
  rows.forEach((r) => { state.last = Math.max(state.last, Number(r.id)); });
  assert.ok(rows.length > 0, "前置条件：确实取回了历史行");
  assert.equal(state.last, before, "游标不能被旧 id 拉回去");
});

test("课堂隔离：不同课堂号的弹幕互不串台", async () => {
  MC.reset();
  CF.setIdentity("student", "ISAD", "张三");
  await CF.sendDanmaku("ISAD 的弹幕");
  CF.setIdentity("student", "DEMO", "张三");
  await CF.sendDanmaku("DEMO 的弹幕");

  /* 查询的课堂号取自当前身份（roomOf()），因此先切回 ISAD 再查 */
  CF.setIdentity("student", "ISAD", "张三");
  const isad = await CF.fetchDanmaku(0, 50);
  CF.setIdentity("student", "DEMO", "张三");
  const demo = await CF.fetchDanmaku(0, 50);
  assert.equal(isad.length, 1);
  assert.equal(demo.length, 1);
  assert.match(isad[0].content, /ISAD/);
  assert.match(demo[0].content, /DEMO/);
});