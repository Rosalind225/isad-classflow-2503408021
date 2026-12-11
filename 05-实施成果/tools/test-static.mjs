/* ===========================================================
   静态约束检查（对应 TC-17、NFR-06 / NFR-07 / NFR-08）
   运行：node tools/test-static.mjs
   做法：直接对交付的源码做文本断言，防止「改着改着」把
        硬编码仓库、调试输出、明文凭据又写回去；并用 node --check
        做一次语法回归。
   =========================================================== */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const RUNTIME_JS = ["classflow.js", "classflow-cloud.js", "classflow-core.js", "classflow-archive.js"];
const src = Object.fromEntries(RUNTIME_JS.map((f) => [f, read(f)]));
const main = src["classflow.js"];
const core = src["classflow-core.js"];
const css = read("classflow-addon.css");

test("仓库地址必须可配置：无硬编码 owner/repo，默认空值", () => {
  assert.equal(main.includes("DSDH-Python/ISAD"), false, "不得残留课程生产仓库路径");
  assert.equal(main.includes('repos/DSDH-ar/ISAD'), false, "也不得硬编码个人仓库");
  assert.match(main, /GH_REPO_DEFAULT\s*=\s*""/, "默认值必须为空，强制使用者填写");
  assert.match(main, /GH_REPO_KEY/, "必须走 localStorage 记住用户填写的仓库");
  assert.match(main, /function getGithubRepo\(\)/);
  assert.match(main, /owner\/repo/, "未填写时要有明确的格式提示");
});

test("未配置仓库时 repoApi() 必须抛错而不是打到默认仓库", () => {
  assert.match(main, /function repoApi\(\)[\s\S]{0,220}throw new Error\("请先填写仓库/, "repoApi 要先校验再拼 URL");
});

test("运行时源码不得残留调试输出", () => {
  for (const f of RUNTIME_JS) {
    assert.equal(/console\.(log|debug|trace)\s*\(/.test(src[f]), false, `${f} 残留 console 调试输出`);
  }
});

test("四个运行时脚本语法检查全部通过（node --check）", () => {
  for (const f of RUNTIME_JS) {
    assert.doesNotThrow(() => {
      execFileSync(process.execPath, ["--check", path.join(ROOT, f)], { stdio: "pipe" });
    }, `${f} 语法不通过`);
  }
});

test("源码与样式里不得出现 GitHub 令牌明文形态", () => {
  const all = RUNTIME_JS.map((f) => src[f]).join("\n") + css;
  assert.equal(/ghp_[A-Za-z0-9]{20,}/.test(all), false, "发现 ghp_ 形态令牌");
  assert.equal(/github_pat_[A-Za-z0-9_]{20,}/.test(all), false, "发现 github_pat_ 形态令牌");
});

test("无障碍与移动端可用性样式在位", () => {
  assert.match(css, /:focus-visible/, "必须有键盘焦点描边");
  assert.match(css, /prefers-reduced-motion/, "必须尊重减弱动效偏好");
  assert.match(css, /min-height:\s*40px/, "可点区域不小于 40px");
});

test("悬浮条保留原有五项能力并新增归档入口", () => {
  const marks = ["roster", "live", "danmaku", "practice", "export", "archive"];
  for (const m of marks) assert.ok(main.includes(`data-cf="${m}"`), `缺少 ${m} 按钮`);
});

test("核心层版本与 SCHEMA 版本可追溯", () => {
  assert.match(core, /var VERSION = "1\.1\.0"/);
  assert.match(core, /var SCHEMA_VERSION = "1\.0"/);
});

test("归档字段口径与 D4 文档一致（脱敏字段名）", () => {
  for (const key of ["学号指纹", "学号后四位", "归档时间", "是否重复提交"]) {
    assert.ok(core.includes(key), `核心层缺少字段「${key}」`);
  }
  assert.equal(/["']学号["']\s*:/.test(core), false, "归档结构里不应出现原始学号字段");
});