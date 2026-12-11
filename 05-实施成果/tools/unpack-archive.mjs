/* ===========================================================
   归档包落盘工具（离线备用路径）
   用法：node tools/unpack-archive.mjs <归档包.json> [输出目录]
   作用：把课堂数据归档包拆成独立文本文件，逐个校验 sha256 后落盘，
        便于在浏览器不支持直接提交时，先下载再手动放进仓库。
   =========================================================== */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const core = require("../classflow-core.js");

const input = process.argv[2];
const outRoot = process.argv[3] || path.resolve(process.cwd(), "课堂数据");

if (!input) {
  console.error("用法：node tools/unpack-archive.mjs <归档包.json> [输出目录]");
  process.exit(1);
}

const raw = fs.readFileSync(input, "utf8");
const pack = JSON.parse(raw);
if (pack.kind !== "cf-archive-bundle") {
  console.error("不是 ClassFlow 归档包（kind=" + pack.kind + "）");
  process.exit(1);
}

const dir = path.join(outRoot, pack.sessionId);
fs.mkdirSync(dir, { recursive: true });

let ok = 0, bad = 0;
const verified = new Set((pack.manifest.files || []).map((f) => f.path));
for (const [name, content] of Object.entries(pack.files)) {
  fs.writeFileSync(path.join(dir, name), content, "utf8");
  const meta = (pack.manifest.files || []).find((f) => f.path === name);
  const actual = core.sha256Hex(content);
  if (!meta) {
    console.log("· " + name + " 已写入（manifest 未登记）");
    continue;
  }
  if (actual === meta.sha256 && Buffer.byteLength(content, "utf8") === meta.bytes) {
    ok++;
    console.log("✓ " + name + "  " + meta.bytes + " B  sha256 " + actual.slice(0, 12) + "…");
  } else {
    bad++;
    console.log("✗ " + name + " 指纹不一致：期望 " + meta.sha256.slice(0, 12) + "… 实际 " + actual.slice(0, 12) + "…");
  }
  verified.delete(name);
}
if (verified.size) {
  console.log("! manifest 登记了但包内缺失：" + [...verified].join(", "));
  bad += verified.size;
}

console.log("\n落盘目录：" + dir);
console.log("校验结果：" + ok + " 个文件通过，" + bad + " 个异常");
process.exit(bad ? 2 : 0);