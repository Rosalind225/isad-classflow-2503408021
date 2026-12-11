/* ===========================================================
   ClassFlow Core · 纯函数层（v1.1 新增）
   作用：把「校验 / 统计 / 脱敏 / 归档 / 公平性」这些不依赖 DOM
        与网络的逻辑从 classflow.js 中抽离，便于在 Node 中直接
        跑自动化测试（tools/test-core.mjs），也便于教师端 / PPT
        端 / 教材端复用同一套判定口径。
   形态：UMD。浏览器挂 window.ClassFlowCore；Node 走 module.exports。
   依赖：无。
   =========================================================== */
(function(root, factory){
  if(typeof module === "object" && module.exports){ module.exports = factory(); }
  else { root.ClassFlowCore = factory(); }
})(typeof globalThis !== "undefined" ? globalThis : this, function(){
  "use strict";

  var VERSION = "1.1.0";
  var SCHEMA_VERSION = "1.0";

  var STATUS = ["正常", "请假", "缺勤", "迟到", "早退", "其他"];
  var STATUS_CODE = {"正常":"normal", "请假":"leave", "缺勤":"absent", "迟到":"late", "早退":"early", "其他":"other"};
  var MAJOR_PLACEHOLDER = "未填写";
  var OPTION_LABELS = ["A", "B", "C", "D", "E", "F"];
  /* 学号规则：8—12 位纯数字（与 FR-01 一致，可在此单点调整） */
  var SID_PATTERN = /^\d{8,12}$/;

  /* ---------------- 基础工具 ---------------- */
  function trim(v){ return String(v == null ? "" : v).replace(/[\u00a0\u3000]/g, " ").trim(); }

  /* 全角数字 / 空格 / 连字符归一化，避免 Excel 复制来的学号被判非法 */
  function normalizeStudentId(v){
    var s = trim(v).replace(/[\uff10-\uff19]/g, function(c){
      return String.fromCharCode(c.charCodeAt(0) - 0xfee0);
    });
    return s.replace(/[\s\-_]/g, "");
  }
  function isStudentIdValid(sid){ return SID_PATTERN.test(normalizeStudentId(sid)); }

  function normalizeStatus(v){
    var s = trim(v);
    return STATUS.indexOf(s) > -1 ? s : "正常";
  }

  /* ---------------- 名单导入校验（A1） ----------------
     parsed : parseRosterText() 的返回，需含 {rows, hasHeader, lineBase}
     mapping: {学号:列号, 姓名:列号, ...}，列号为 0 基
     existing: 追加模式下已存在的学生数组（可为空）
     返回：{rows, summary, problems}
       rows[i] = {line, 序号,学号,姓名,专业,状态,备注,
                  errors[], warnings[], majorDefaulted, duplicateOf}
  ------------------------------------------------------ */
  function validateImport(parsed, mapping, existing, options){
    var opt = options || {};
    var list = (parsed && parsed.rows) || [];
    var map = mapping || {};
    var lineBase = parsed && typeof parsed.lineBase === "number"
      ? parsed.lineBase
      : (parsed && parsed.hasHeader ? 2 : 1);

    var seen = Object.create(null);
    (existing || []).forEach(function(s){
      var key = normalizeStudentId(s.学号);
      if(key && !seen[key]) seen[key] = "已导入名单";
    });

    var rows = [], problems = [];
    var summary = {
      total: list.length, ok: 0, skipped: 0,
      duplicate: 0, invalidId: 0, missingName: 0,
      missingMajor: 0, normalizedId: 0
    };

    function cell(row, key){
      var idx = map[key];
      return idx === undefined || idx === null ? "" : trim(row[idx]);
    }

    list.forEach(function(raw, i){
      var line = lineBase + i;
      var sidRaw = cell(raw, "学号");
      var sid = normalizeStudentId(sidRaw);
      var name = cell(raw, "姓名");
      var major = cell(raw, "专业");
      var errors = [], warnings = [];

      if(!sid && !name){
        summary.skipped++;
        problems.push({line: line, level: "error", code: "EMPTY_ROW", message: "空行，已跳过"});
        return;
      }
      if(!name){
        errors.push({code: "MISSING_NAME", message: "姓名为空"});
      }
      if(!sid) {
        errors.push({code: "MISSING_ID", message: "学号为空"});
      } else if(!isStudentIdValid(sid)){
        errors.push({code: "INVALID_ID", message: "学号格式非法（需 8–12 位数字）：" + sidRaw});
      } else if(seen[sid]){
        errors.push({code: "DUPLICATE_ID", message: "学号重复（" + seen[sid] + "）：" + sid});
      }

      var majorDefaulted = false;
      if(!major){
        major = MAJOR_PLACEHOLDER;
        majorDefaulted = true;
        warnings.push({code: "MISSING_MAJOR", message: "专业为空，已填「" + MAJOR_PLACEHOLDER + "」"});
      }
      if(sidRaw && sid && sidRaw !== sid){
        warnings.push({code: "ID_NORMALIZED", message: "学号已归一化：" + sidRaw + " → " + sid});
      }

      var row = {
        line: line, 序号: 0, 学号: sid, 姓名: name, 专业: major,
        状态: normalizeStatus(cell(raw, "状态")),
        备注: cell(raw, "备注"),
        errors: errors, warnings: warnings,
        majorDefaulted: majorDefaulted, duplicateOf: ""
      };

      if(errors.length){
        summary.skipped++;
        problems.push({
          line: line, level: "error", code: errors[0].code,
          message: errors[0].message, name: name || "（无姓名）"
        });
        if(errors[0].code === "DUPLICATE_ID") summary.duplicate++;
        else if(errors[0].code === "INVALID_ID") summary.invalidId++;
        else if(errors[0].code === "MISSING_NAME") summary.missingName++;
        rows.push(row);
        return;
      }

      seen[sid] = "第 " + line + " 行";
      if(majorDefaulted) summary.missingMajor++;
      if(sidRaw !== sid) summary.normalizedId++;
      if(warnings.length){
        problems.push({line: line, level: "warn", code: warnings[0].code, message: warnings[0].message, name: name});
      }
      summary.ok++;
      rows.push(row);
    });

    var seq = 0;
    rows.forEach(function(r){
      r.序号 = r.errors.length ? "" : (++seq);
    });
    return {rows: rows, summary: summary, problems: problems};
  }

  /* 把校验结果转成名单对象（只保留通过行） */
  function toStudents(validated){
    var out = [];
    (validated.rows || []).forEach(function(r){
      if(r.errors && r.errors.length) return;
      out.push({
        序号: out.length + 1,
        学号: r.学号, 姓名: r.姓名, 专业: r.专业,
        状态: r.状态, 备注: r.备注 || ""
      });
    });
    return out;
  }

  function buildRosterPayload(students, course, updatedAt){
    return {
      课程: course || "信息系统分析与设计",
      更新时间: updatedAt || "",
      学生: (students || []).map(function(s, i){
        return {
          序号: Number(s.序号) || (i + 1),
          学号: String(s.学号 == null ? "" : s.学号),
          姓名: String(s.姓名 == null ? "" : s.姓名),
          专业: String(s.专业 == null || s.专业 === "" ? MAJOR_PLACEHOLDER : s.专业),
          状态: normalizeStatus(s.状态),
          备注: String(s.备注 == null ? "" : s.备注)
        };
      })
    };
  }

  /* ---------------- 答题统计（A4） ----------------
     answers: [{id, display_name, choice, created_at}]
     返回含：选项人数 / 占比 / 正确率 / 重复提交 / 空状态标记
     判定口径：同一作答人同一题多次提交，只计「首次」，其余计为重复。
  ------------------------------------------------ */
  function computeStats(answers, options, answerIndex, rosterSize){
    var opts = (options || []).map(function(o){ return String(o == null ? "" : o); });
    var n = opts.length || 4;
    var counts = new Array(n).fill(0);
    var total = (answers || []).length;
    var invalid = 0, duplicate = 0;
    var firstBy = Object.create(null);
    var dupNames = Object.create(null);

    (answers || []).forEach(function(a){
      var key = trim(a.display_name) || ("#id" + a.id);
      var choice = parseInt(a.choice, 10);
      if(!(choice >= 0 && choice < n)){ invalid++; return; }
      if(firstBy[key] === undefined){
        firstBy[key] = choice;
        counts[choice]++;
      } else {
        duplicate++;
        dupNames[key] = (dupNames[key] || 1) + 1;
      }
    });

    var valid = total - invalid;
    var counted = valid - duplicate;
    var duplicates = Object.keys(dupNames).map(function(k){
      return {display_name: k, times: dupNames[k]};
    }).sort(function(a, b){ return b.times - a.times; });

    var items = counts.map(function(c, i){
      return {
        index: i, label: OPTION_LABELS[i] || String(i + 1),
        text: opts[i] || "", count: c,
        pct: counted ? Math.round(c * 1000 / counted) / 10 : 0
      };
    });

    var res = {
      isEmpty: counted === 0,
      total: total, counted: counted, invalid: invalid, duplicate: duplicate,
      students: Object.keys(firstBy).length,
      rosterSize: rosterSize || 0,
      absent: rosterSize ? Math.max(rosterSize - Object.keys(firstBy).length, 0) : 0,
      options: items,
      duplicates: duplicates,
      maxCount: items.reduce(function(m, x){ return Math.max(m, x.count); }, 0)
    };
    if(answerIndex !== undefined && answerIndex !== null && answerIndex !== "" && parseInt(answerIndex, 10) >= 0){
      var ai = parseInt(answerIndex, 10);
      res.answerIndex = ai;
      res.answerLabel = OPTION_LABELS[ai] || String(ai + 1);
      res.correctCount = counts[ai] || 0;
      res.correctRate = counted ? Math.round((counts[ai] || 0) * 1000 / counted) / 10 : 0;
    }
    return res;
  }

  /* ---------------- CSV（A4 导出） ---------------- */
  function csvCell(v){
    var s = String(v == null ? "" : v);
    if(/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function toCsv(header, rows, withBom){
    var lines = [header.map(csvCell).join(",")];
    (rows || []).forEach(function(r){ lines.push(r.map(csvCell).join(",")); });
    var body = lines.join("\r\n");
    return (withBom === false ? "" : "\ufeff") + body + "\r\n";
  }
  function statsToCsv(question, stats){
    var header = ["题目ID", "题干", "选项", "选项内容", "人数", "占比(%)", "是否正确答案", "作答人数", "正确人数", "正确率(%)", "重复提交", "无效选项"];
    var rows = [];
    (stats.options || []).forEach(function(o){
      rows.push([
        question && question.id != null ? question.id : "",
        question && question.stem ? question.stem : "",
        o.label, o.text, o.count, o.pct,
        stats.answerIndex === o.index ? "是" : "",
        stats.counted, stats.correctCount == null ? "" : stats.correctCount,
        stats.correctRate == null ? "" : stats.correctRate,
        stats.duplicate, stats.invalid
      ]);
    });
    rows.push(["", "", "合计", "", stats.counted, 100, "", stats.counted,
      stats.correctCount == null ? "" : stats.correctCount,
      stats.correctRate == null ? "" : stats.correctRate, stats.duplicate, stats.invalid]);
    return toCsv(header, rows);
  }

  /* ---------------- SHA-256（同步，用于学号脱敏 / 文件指纹） ---------------- */
  var K = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ];
  function utf8Bytes(str){
    var out = [], s = String(str);
    for(var i = 0; i < s.length; i++){
      var c = s.charCodeAt(i);
      if(c < 0x80) out.push(c);
      else if(c < 0x800){ out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f)); }
      else if(c >= 0xd800 && c <= 0xdbff && i + 1 < s.length){
        var c2 = s.charCodeAt(i + 1);
        var cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
        i++;
      } else { out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f)); }
    }
    return out;
  }
  function sha256Hex(input){
    var bytes = utf8Bytes(input);
    var bitLen = bytes.length * 8;
    bytes = bytes.slice();
    bytes.push(0x80);
    while(bytes.length % 64 !== 56) bytes.push(0);
    var hi = Math.floor(bitLen / 0x100000000), lo = bitLen >>> 0;
    bytes.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
    bytes.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);

    var h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    var w = new Array(64);
    for(var off = 0; off < bytes.length; off += 64){
      for(var i = 0; i < 16; i++){
        w[i] = (bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16) |
               (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3];
      }
      for(var j = 16; j < 64; j++){
        var s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        var s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
      }
      var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
      for(var k = 0; k < 64; k++){
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ (~e & g);
        var t1 = (hh + S1 + ch + K[k] + w[k]) | 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0;
        d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
      h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
    }
    return h.map(function(x){ return ("00000000" + (x >>> 0).toString(16)).slice(-8); }).join("");
  }
  function rotr(x, n){ return (x >>> n) | (x << (32 - n)); }

  /* 学号脱敏：sha256(salt + ":" + 学号) 前 10 位 + 后四位，可逆性为 0 */
  function maskStudentId(sid, salt){
    var s = normalizeStudentId(sid);
    if(!s) return {sid_hash: "", sid_tail4: ""};
    return {
      sid_hash: sha256Hex((salt || "isad") + ":" + s).slice(0, 10),
      sid_tail4: s.length > 4 ? s.slice(-4) : ""
    };
  }
  function maskName(name, mode){
    var n = trim(name);
    if(mode !== "mask" || !n) return n;
    if(n.length <= 1) return n + "*";
    return n.charAt(0) + "*".repeat(Math.min(n.length - 1, 2));
  }

  /* ---------------- 教师身份（A3） ----------------
     只用不可逆哈希校验：PBKDF2-HMAC-SHA256。
     记录形如 {v:1, kdf:"PBKDF2-SHA256", iter:120000, salt:"hex", hash:"hex"}
     verifyTeacherCode 为异步（浏览器 WebCrypto / Node WebCrypto 通用）。
  ------------------------------------------------ */
  var TEACHER_ITER = 120000;
  function hexToBytes(hex){
    var out = new Uint8Array(hex.length / 2);
    for(var i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }
  function bytesToHex(buf){
    var b = new Uint8Array(buf), s = "";
    for(var i = 0; i < b.length; i++) s += ("0" + b[i].toString(16)).slice(-2);
    return s;
  }
  function subtle(){
    var c = (typeof globalThis !== "undefined" && globalThis.crypto) || null;
    return c && c.subtle ? c.subtle : null;
  }
  function pbkdf2Hex(code, saltHex, iter, lenBytes){
    var st = subtle();
    if(!st) return Promise.reject(new Error("当前环境不支持 WebCrypto，无法校验教师口令"));
    var keyBytes = utf8Bytes(String(code));
    return st.importKey("raw", new Uint8Array(keyBytes), {name:"PBKDF2"}, false, ["deriveBits"])
      .then(function(key){
        return st.deriveBits({
          name:"PBKDF2", salt:hexToBytes(saltHex),
          iterations: iter || TEACHER_ITER, hash:"SHA-256"
        }, key, (lenBytes || 32) * 8);
      })
      .then(bytesToHex);
  }
  function makeTeacherRecord(code, saltHex, iter){
    var salt = saltHex || bytesToHex(randBytes(16));
    var it = iter || TEACHER_ITER;
    return pbkdf2Hex(code, salt, it).then(function(hash){
      return {v:1, kdf:"PBKDF2-SHA256", iter: it, salt: salt, hash: hash};
    });
  }
  function verifyTeacherCode(code, record){
    if(!record || !record.salt || !record.hash) return Promise.resolve(false);
    var c = trim(code);
    if(!c) return Promise.resolve(false);
    return pbkdf2Hex(c, record.salt, record.iter || TEACHER_ITER, record.hash.length / 2)
      .then(function(hex){ return timingSafeEqual(hex, record.hash); });
  }
  function timingSafeEqual(a, b){
    var x = String(a || ""), y = String(b || "");
    if(x.length !== y.length) return false;
    var diff = 0;
    for(var i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
    return diff === 0;
  }
  function randBytes(n){
    var out = new Uint8Array(n);
    var c = (typeof globalThis !== "undefined" && globalThis.crypto) || null;
    if(c && c.getRandomValues) c.getRandomValues(out);
    else for(var i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
    return out;
  }
  /* randHex(n)：n 是「字节数」，返回 2n 个十六进制字符。
     例：randHex(16) → 32 字符（教师口令记录里的 salt 就是它）。 */
  function randHex(n){ return bytesToHex(randBytes(n || 16)); }

  /* ---------------- 一次性课堂码（A3 辅助） ---------------- */
  function makeClassCode(digits){
    var n = digits || 6, s = "";
    var b = randBytes(n);
    for(var i = 0; i < n; i++) s += String(b[i] % 10);
    return s;
  }
  function hashClassCode(code, salt){ return sha256Hex((salt || "") + ":" + trim(code)); }
  function verifyClassCode(code, rec, now){
    if(!rec) return {ok:false, reason:"NO_CODE"};
    var t = now == null ? Date.now() : now;
    if(t > rec.expireAt) return {ok:false, reason:"EXPIRED"};
    if(hashClassCode(code, rec.salt) !== rec.hash) return {ok:false, reason:"MISMATCH"};
    return {ok:true, reason:"OK"};
  }

  /* ---------------- 可复现随机点名（公平性） ----------------
     同一 seed 必然得到同一顺序，课后可由教师/学生用 seed 复算。
  ------------------------------------------------ */
  function seedFromString(str){
    var h = 2166136261 >>> 0;
    var s = String(str);
    for(var i = 0; i < s.length; i++){
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }
  function mulberry32(seed){
    var a = seed >>> 0;
    return function(){
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pickStudent(students, seed, exclude){
    var pool = (students || []).filter(function(s){
      return !exclude || exclude.indexOf(String(s.学号)) < 0;
    });
    if(!pool.length) return null;
    var rnd = mulberry32(seedFromString(seed));
    return pool[Math.floor(rnd() * pool.length)];
  }
  function pickOrder(students, seed){
    var arr = (students || []).slice();
    var rnd = mulberry32(seedFromString(seed));
    for(var i = arr.length - 1; i > 0; i--){
      var j = Math.floor(rnd() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  /* ---------------- 消息去重（A2） ---------------- */
  function createDedup(maxSize){
    var seen = Object.create(null);
    var order = [];
    var cap = maxSize || 500;
    return {
      has: function(id){ return !!seen[id]; },
      add: function(id){
        if(seen[id]) return false;
        seen[id] = true;
        order.push(id);
        if(order.length > cap){ delete seen[order.shift()]; }
        return true;
      },
      size: function(){ return order.length; },
      clear: function(){ seen = Object.create(null); order = []; }
    };
  }

  /* ---------------- 课堂数据归档（A5） ----------------
     产出可直接提交到 GitHub 的纯文本文件集合。
  ------------------------------------------------ */
  function pad2(n){ return n < 10 ? "0" + n : String(n); }
  function dateParts(d){
    return {
      y: d.getFullYear(), m: pad2(d.getMonth() + 1), d: pad2(d.getDate()),
      hh: pad2(d.getHours()), mm: pad2(d.getMinutes()), ss: pad2(d.getSeconds())
    };
  }
  function isoLocal(d){ var p = dateParts(d); return p.y + "-" + p.m + "-" + p.d + "T" + p.hh + ":" + p.mm + ":" + p.ss; }

  function buildArchive(input){
    var opt = input || {};
    var now = opt.now ? new Date(opt.now) : new Date();
    var p = dateParts(now);
    var room = trim(opt.room) || "ISAD";
    var label = trim(opt.label) || ("第" + (opt.sessionNo || 1) + "次课");
    var sessionId = opt.sessionId || (p.y + p.m + p.d + "-" + room + "-" + (opt.sessionNo || 1));
    var privacy = opt.privacy || {};
    var salt = privacy.salt || "isad-class-archive";
    var students = opt.students || [];
    var danmaku = opt.danmaku || [];
    var questions = opt.questions || [];
    var answers = opt.answers || [];

    /* 1. roster.snapshot.json */
    var roster = {
      schemaVersion: SCHEMA_VERSION,
      课程: opt.course || "信息系统分析与设计",
      课堂号: room,
      课堂场次: label,
      会话ID: sessionId,
      快照时间: isoLocal(now),
      隐私: {
        学号处理: "sha256(salt:学号) 取前 10 位 + 后四位",
        姓名处理: privacy.nameMask === "mask" ? "保留姓氏，其余以 * 代替" : "按课堂实名保留",
        说明: "原始学号不入库；如需核对，教师可用本地工具按同一 salt 复算。"
      },
      学生: students.map(function(s, i){
        var m = maskStudentId(s.学号, salt);
        return {
          序号: Number(s.序号) || (i + 1),
          学号指纹: m.sid_hash || String(s.学号 || ""),
          学号后四位: m.sid_tail4 || String(s.学号 || "").slice(-4),
          姓名: maskName(s.姓名, privacy.nameMask),
          专业: s.专业 || MAJOR_PLACEHOLDER,
          状态: normalizeStatus(s.状态),
          备注: s.备注 || ""
        };
      })
    };

    /* 2. attendance.csv */
    var attRows = roster.学生.map(function(s){
      return [s.序号, s.学号指纹, s.学号后四位, s.姓名, s.专业, s.状态, s.备注, isoLocal(now)];
    });
    var attendanceCsv = toCsv(["序号", "学号指纹", "学号后四位", "姓名", "专业", "状态", "备注", "归档时间"], attRows);

    /* 3. danmaku.jsonl —— 一行一条，便于 git diff 与逐条追溯 */
    var dmLines = danmaku.map(function(d){
      return JSON.stringify({
        id: d.id, ts: d.created_at || d.ts || "", nickname: d.nickname,
        content: d.content, visible: d.visible !== false
      });
    });
    var danmakuJsonl = dmLines.join("\n") + (dmLines.length ? "\n" : "");

    /* 4. questions.json —— 含答案与解析（仅教师仓库存档） */
    var questionList = questions.map(function(q){
      return {
        id: q.id, stem: q.stem,
        options: Array.isArray(q.options) ? q.options : parseOptions(q.options),
        answerIndex: q.answer_index == null ? null : Number(q.answer_index),
        explanation: q.explanation || "",
        published: q.published !== false,
        publishedAt: q.created_at || "",
        stats: computeStats(
          answers.filter(function(a){ return String(a.question_id) === String(q.id); }),
          Array.isArray(q.options) ? q.options : parseOptions(q.options),
          q.answer_index, students.length
        )
      };
    });

    /* 5. answers.csv —— 明细 + 是否重复 */
    var ansRows = [];
    var seen = Object.create(null);
    answers.forEach(function(a){
      var q = questionList.filter(function(x){ return String(x.id) === String(a.question_id); })[0];
      var key = a.question_id + "|" + trim(a.display_name);
      var isDup = !!seen[key];
      seen[key] = true;
      ansRows.push([
        a.question_id, q ? q.stem : "",
        maskName(a.display_name, privacy.nameMask),
        OPTION_LABELS[parseInt(a.choice, 10)] || "",
        q && q.answerIndex != null ? (parseInt(a.choice, 10) === q.answerIndex ? "正确" : "错误") : "",
        a.created_at || "", isDup ? "是" : "否"
      ]);
    });
    var answersCsv = toCsv(["题目ID", "题干", "作答人", "选项", "判定", "提交时间", "是否重复提交"], ansRows);

    /* 6. stats.json */
    var statsJson = JSON.stringify({
      sessionId: sessionId,
      生成时间: isoLocal(now),
      题目: questionList.map(function(q){
        return {id: q.id, stem: q.stem, 选项: q.stats.options, 作答人数: q.stats.counted,
               正确率: q.stats.correctRate == null ? null : q.stats.correctRate,
               重复提交: q.stats.duplicate, 无效选项: q.stats.invalid};
      })
    }, null, 2) + "\n";

    /* 7. README.md —— 字段口径 */
    var readme = [
      "# 课堂数据归档 · " + label,
      "",
      "- 会话 ID：`" + sessionId + "`",
      "- 课堂号：`" + room + "`",
      "- 归档时间：" + isoLocal(now),
      "- 生成工具：ClassFlow v1.1 `classflow-archive.js`（schema " + SCHEMA_VERSION + "）",
      "",
      "| 文件 | 格式 | 字段口径 |",
      "| --- | --- | --- |",
      "| `manifest.json` | JSON | 会话元信息、计数、隐私策略、各文件 sha256 |",
      "| `roster.snapshot.json` | JSON | 名单与考勤状态快照；学号以 sha256 指纹 + 后四位替代 |",
      "| `attendance.csv` | CSV(UTF-8 BOM) | 序号 / 学号指纹 / 后四位 / 姓名 / 专业 / 状态 / 备注 / 归档时间 |",
      "| `danmaku.jsonl` | JSON Lines | 每行一条：id / ts / nickname / content / visible |",
      "| `questions.json` | JSON | 题目、选项、正确答案、解析与单题统计 |",
      "| `answers.csv` | CSV(UTF-8 BOM) | 作答明细，含判定与是否重复提交 |",
      "| `stats.json` | JSON | 逐题选项分布与正确率汇总 |",
      "",
      "提交频率：下课时全量归档一次；课中可每 5 分钟增量归档一次（只增不改）。",
      "隐私边界：原始学号不进入仓库；姓名按课堂实名保留，如需匿名归档可在导出时开启姓名脱敏。",
      ""
    ].join("\n");

    var files = {
      "README.md": readme,
      "roster.snapshot.json": JSON.stringify(roster, null, 2) + "\n",
      "attendance.csv": attendanceCsv,
      "danmaku.jsonl": danmakuJsonl,
      "questions.json": JSON.stringify(questionList, null, 2) + "\n",
      "answers.csv": answersCsv,
      "stats.json": statsJson
    };

    var statusCount = {};
    STATUS.forEach(function(s){ statusCount[s] = 0; });
    students.forEach(function(s){ statusCount[normalizeStatus(s.状态)]++; });

    var manifest = {
      schemaVersion: SCHEMA_VERSION,
      generator: "ClassFlow v1.1 archive",
      sessionId: sessionId,
      room: room,
      场次: label,
      日期: p.y + "-" + p.m + "-" + p.d,
      openedAt: opt.openedAt || "",
      closedAt: isoLocal(now),
      teacher: opt.teacher || "",
      counts: {
        学生: students.length,
        考勤: statusCount,
        弹幕: danmaku.length,
        题目: questions.length,
        作答: answers.length
      },
      privacy: {
        studentIdMask: "sha256-10+tail4",
        nameMask: privacy.nameMask === "mask" ? "mask" : "none"
      },
      files: Object.keys(files).map(function(name){
        return {path: name, bytes: utf8Bytes(files[name]).length, sha256: sha256Hex(files[name])};
      })
    };
    files["manifest.json"] = JSON.stringify(manifest, null, 2) + "\n";

    return {sessionId: sessionId, manifest: manifest, files: files};
  }

  function parseOptions(raw){
    if(Array.isArray(raw)) return raw;
    try { var a = JSON.parse(raw || "[]"); return Array.isArray(a) ? a : []; } catch(e){ return []; }
  }

  /* 归档路径：课堂数据/<会话ID>/<文件> */
  function archiveDir(sessionId){
    return "课堂数据/" + sessionId + "/";
  }

  return {
    VERSION: VERSION,
    SCHEMA_VERSION: SCHEMA_VERSION,
    STATUS: STATUS,
    STATUS_CODE: STATUS_CODE,
    MAJOR_PLACEHOLDER: MAJOR_PLACEHOLDER,
    OPTION_LABELS: OPTION_LABELS,
    SID_PATTERN: SID_PATTERN,
    trim: trim,
    normalizeStudentId: normalizeStudentId,
    isStudentIdValid: isStudentIdValid,
    normalizeStatus: normalizeStatus,
    validateImport: validateImport,
    toStudents: toStudents,
    buildRosterPayload: buildRosterPayload,
    computeStats: computeStats,
    toCsv: toCsv,
    statsToCsv: statsToCsv,
    sha256Hex: sha256Hex,
    maskStudentId: maskStudentId,
    maskName: maskName,
    makeTeacherRecord: makeTeacherRecord,
    verifyTeacherCode: verifyTeacherCode,
    randHex: randHex,
    makeClassCode: makeClassCode,
    hashClassCode: hashClassCode,
    verifyClassCode: verifyClassCode,
    seedFromString: seedFromString,
    mulberry32: mulberry32,
    pickStudent: pickStudent,
    pickOrder: pickOrder,
    createDedup: createDedup,
    buildArchive: buildArchive,
    archiveDir: archiveDir,
    parseOptions: parseOptions,
    isoLocal: isoLocal
  };
});