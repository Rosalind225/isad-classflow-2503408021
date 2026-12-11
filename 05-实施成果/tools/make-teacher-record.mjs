/* ===========================================================
   教师口令记录生成器（部署工具，不进前端运行路径）
   用法：node tools/make-teacher-record.mjs "你的新口令"
   输出：可直接粘贴到 classflow-cloud.js 中 CFG.teacherAuth 的片段
   说明：只输出 PBKDF2 记录（salt + hash），不落盘、不打印口令本身。
   =========================================================== */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const core = require("../classflow-core.js");

const code = process.argv[2];
if (!code || code.length < 8) {
  console.error('用法：node tools/make-teacher-record.mjs "至少 8 位的口令"');
  process.exit(1);
}

const salt = core.randHex(16);
const rec = await core.makeTeacherRecord(code, salt);

console.log("/* 把下面这段替换 classflow-cloud.js 中的 CFG.teacherAuth */");
console.log("teacherAuth: " + JSON.stringify({
  v: rec.v, kdf: rec.kdf, iter: rec.iter, salt: rec.salt, hash: rec.hash
}, null, 2).replace(/"(\w+)":/g, "$1:") + ",");

const ok = await core.verifyTeacherCode(code, rec);
console.log("/* 自检：口令回验 " + (ok ? "通过" : "失败") + "；记录长度 " + rec.hash.length + " 位十六进制 */");