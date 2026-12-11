/* ===========================================================
   ClassFlow Archive · 过程化课堂数据入仓（v1.1 新增，A5 / 方向 1）
   作用：把一堂课的名单与考勤、弹幕、题目、答卷、统计以「可阅读、
        可版本化、可追溯」的纯文本写入 GitHub 仓库（或导出为
        单个 JSON 包后由 Node 脚本落盘）。
   依赖：classflow-core.js（buildArchive / sha256 / 脱敏）、
         classflow-cloud.js（拉取课堂数据）、
         教师已通过身份校验（否则云端列级权限会拒绝读取答案列）。
   提交频率：下课时全量归档一次；课中可每 5 分钟增量归档（只增不改）。
   隐私边界：学号默认只以 sha256 指纹 + 后四位入仓；姓名默认按课堂
         实名保留，可勾选脱敏。
   =========================================================== */
(function(){
  "use strict";

  var BUNDLE_KIND = "cf-archive-bundle";
  var DEFAULT_BRANCH = "main";
  var GH_ROOT = "https://api.github.com";

  function core(){ return window.ClassFlowCore || null; }
  function cloud(){ return window.ClassFlowCloud || null; }
  function trim(v){ return String(v == null ? "" : v).trim(); }
  function esc(v){
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function byId(id){ return document.getElementById(id); }

  /* ---------------- 采集 ---------------- */
  function collect(ctx){
    var c = cloud();
    if(!c) return Promise.reject(new Error("云端数据层未加载"));
    if(ctx.students == null) return Promise.reject(new Error("本机暂无名单，请先导入名单再归档"));
    return Promise.all([
      c.fetchAllDanmaku(500),
      c.fetchQuestions(0),
      c.fetchQuestions(0).then(function(qs){ return c.fetchRoomAnswers(qs); })
    ]).then(function(res){
      return {
        danmaku: res[0] || [],
        questions: res[1] || [],
        answers: res[2] || []
      };
    });
  }

  /* ---------------- 生成 ---------------- */
  function build(ctx, extra){
    var CORE = core();
    if(!CORE) return Promise.reject(new Error("classflow-core.js 未加载"));
    var e = extra || {};
    return collect(ctx).then(function(data){
      var now = new Date();
      var sessionNo = parseInt(e.sessionNo, 10) || 1;
      var label = trim(e.label) || ("第" + sessionNo + "次课");
      var bundle = CORE.buildArchive({
        now: now,
        room: ctx.room || "ISAD",
        sessionNo: sessionNo,
        label: label,
        course: "信息系统分析与设计",
        teacher: ctx.teacher || "",
        openedAt: ctx.openedAt || "",
        students: ctx.students,
        danmaku: data.danmaku,
        questions: data.questions,
        answers: data.answers,
        privacy: {nameMask: e.nameMask ? "mask" : "none", salt: e.salt || "isad-class-archive"}
      });
      bundle.fetched = data;
      return bundle;
    });
  }

  /* ---------------- 导出为单个 JSON 包 ---------------- */
  function toBundleJson(bundle){
    return JSON.stringify({
      kind: BUNDLE_KIND,
      schemaVersion: core().SCHEMA_VERSION,
      sessionId: bundle.sessionId,
      createdAt: new Date().toISOString(),
      manifest: bundle.manifest,
      files: bundle.files
    }, null, 2);
  }
  function downloadBundle(bundle){
    var text = toBundleJson(bundle);
    var blob = new Blob([text], {type:"application/json;charset=utf-8"});
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "classflow-" + bundle.sessionId + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
  }

  /* ---------------- 提交到 GitHub ---------------- */
  function ghHeaders(token){
    return {
      "Authorization": "Bearer " + token,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json"
    };
  }
  function toBase64(str){
    if(window.TextEncoder){
      var bytes = new TextEncoder().encode(str), bin = "";
      for(var i = 0; i < bytes.length; i += 0x8000){
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    }
    return btoa(unescape(encodeURIComponent(str)));
  }
  function putFile(cfg, path, content, message){
    var api = GH_ROOT + "/repos/" + cfg.repo + "/contents/" + path.split("/").map(encodeURIComponent).join("/");
    return fetch(api + "?ref=" + cfg.branch, {headers: ghHeaders(cfg.token), cache:"no-store"})
      .then(function(r){
        if(r.status === 200) return r.json().then(function(j){ return j.sha || null; });
        if(r.status === 404) return null;
        if(r.status === 401) throw new Error("令牌无效或已过期");
        if(r.status === 403) throw new Error("令牌权限不足，或触发了 GitHub 速率限制");
        throw new Error("读取 " + path + " 失败：HTTP " + r.status);
      })
      .then(function(sha){
        var body = {message: message, content: toBase64(content), branch: cfg.branch};
        if(sha) body.sha = sha;
        return fetch(api, {method:"PUT", headers: ghHeaders(cfg.token), body: JSON.stringify(body)})
          .then(function(r){
            return r.json().then(function(j){
              if(!r.ok) throw new Error(j.message || ("写入 " + path + " 失败：HTTP " + r.status));
              return {path: path, commit: (j.commit && j.commit.sha) || ""};
            });
          });
      });
  }
  /* 顺序提交，避免并发触发 GitHub 内容冲突（同文件 409） */
  function commitBundle(bundle, opts, onProgress){
    var cfg = {
      token: trim(opts.token),
      repo: trim(opts.repo),
      branch: trim(opts.branch) || DEFAULT_BRANCH,
      message: trim(opts.message) || ("chore(classflow): 归档课堂数据 " + bundle.sessionId)
    };
    if(!cfg.token) return Promise.reject(new Error("请填写具有 Contents 写权限的令牌"));
    if(!/^[\w.-]+\/[\w.-]+$/.test(cfg.repo)) return Promise.reject(new Error("仓库需写成 owner/repo，例如 luo/isad-classflow-2503408xx"));
    var dir = core().archiveDir(bundle.sessionId);
    var names = Object.keys(bundle.files).sort(function(a, b){
      /* manifest 最后提交，保证它引用的指纹先落库 */
      return (a === "manifest.json" ? 1 : 0) - (b === "manifest.json" ? 1 : 0) || a.localeCompare(b);
    });
    var results = [];
    return names.reduce(function(chain, name){
      return chain.then(function(){
        return putFile(cfg, dir + name, bundle.files[name], cfg.message + " · " + name)
          .then(function(r){ results.push(r); if(onProgress) onProgress(results.length, names.length, name); });
      });
    }, Promise.resolve()).then(function(){ return {dir: dir, results: results}; });
  }

  /* ---------------- 界面 ---------------- */
  function open(ctx){
    if(!ctx || !ctx.openModal){ return; }
    var manifestPreview = null;
    var body =
      '<p class="cf-sub">把本堂课的名单与考勤、弹幕、题目、答卷、统计导出为 <b>可阅读、可版本化</b> 的纯文本，提交到<b>你自己的</b> GitHub 仓库。</p>' +
      '<label class="cf-field"><span>场次名称</span><input id="cfArcLabel" type="text" maxlength="40" placeholder="例如：第14次课"></label>' +
      '<label class="cf-field"><span>场次序号</span><input id="cfArcNo" type="number" min="1" max="99" value="' + (ctx.sessionNo || 14) + '"></label>' +
      '<label class="cf-check"><input type="checkbox" id="cfArcMask"> 姓名脱敏（保留姓氏，其余用 * 代替）</label>' +
      '<p class="cf-sub">学号一律不直接入仓：`roster.snapshot.json` 存 sha256 指纹（前 10 位）+ 后四位；需要核对时教师用同一 salt 本地复算。</p>' +
      '<div id="cfArcPreview"></div>';
    var foot =
      '<button type="button" class="cf-btn" id="cfArcBuild">生成归档预览</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>';
    ctx.openModal("课堂数据归档", body, foot);

    var buildBtn = byId("cfArcBuild");
    if(!buildBtn) return;
    buildBtn.addEventListener("click", function(){
      var box = byId("cfArcPreview");
      box.innerHTML = '<p class="cf-sub">正在从云端拉取本堂课数据…</p>';
      buildBtn.disabled = true;
      build(ctx, {
        label: byId("cfArcLabel").value,
        sessionNo: byId("cfArcNo").value,
        nameMask: byId("cfArcMask").checked,
        salt: "isad-" + (ctx.room || "ISAD")
      }).then(function(bundle){
        manifestPreview = bundle;
        box.innerHTML = renderPreview(bundle);
        buildBtn.disabled = false;
        var dl = byId("cfArcDownload");
        if(dl) dl.addEventListener("click", function(){ downloadBundle(manifestPreview); ctx.toast("已导出 JSON 包"); });
        var cp = byId("cfArcCopy");
        if(cp) cp.addEventListener("click", function(){
          var cfg = {
            token: byId("cfArcToken").value.trim(),
            repo: byId("cfArcRepo").value.trim(),
            branch: byId("cfArcBranch").value.trim() || DEFAULT_BRANCH
          };
          var status = byId("cfArcStatus");
          status.textContent = "正在提交（按文件逐个提交）…";
          commitBundle(manifestPreview, cfg, function(done, total, name){
            status.textContent = "已提交 " + done + "/" + total + "：" + name;
          }).then(function(res){
            status.className = "cf-sub cf-ok-inline";
            status.textContent = "✓ 已归档到 " + cfg.repo + " 的 " + res.dir + "（" + res.results.length + " 个文件）";
            ctx.toast("课堂数据已入仓");
          }).catch(function(err){
            status.className = "cf-sub";
            status.textContent = "提交失败：" + err.message;
            ctx.toast("归档提交失败：" + err.message, "warn");
          });
        });
      }).catch(function(err){
        buildBtn.disabled = false;
        box.innerHTML = '<div class="cf-empty cf-empty-state"><b>拉取数据失败</b><p>' + esc(err.message) +
          "</p><p>请确认：① 已以教师身份进入课堂；② 网络可用；③ 课堂号与本端一致。</p></div>";
      });
    });
  }

  function renderPreview(bundle){
    var m = bundle.manifest;
    var files = Object.keys(bundle.files).sort();
    var rows = files.map(function(name){
      var meta = (m.files.filter(function(f){ return f.path === name; })[0]) || {};
      return "<tr><td><code>" + esc(name) + "</code></td><td>" + (meta.bytes || 0) +
        "</td><td><code>" + esc((meta.sha256 || "").slice(0, 12)) + "…</code></td></tr>";
    }).join("");
    return '<div class="cf-summary"><b class="cf-sum-ok">归档就绪：' + esc(m.sessionId) + "</b>" +
        "<span>学生 " + m.counts.学生 + " · 弹幕 " + m.counts.弹幕 + " · 题目 " + m.counts.题目 + " · 作答 " + m.counts.作答 + "</span></div>" +
      '<div class="cf-table-scroll"><table class="cf-table"><thead><tr><th>文件</th><th>字节</th><th>sha256</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
      '<details class="cf-problems" open><summary>提交到 GitHub（owner/repo，只写自己的仓库）</summary>' +
        '<label class="cf-field"><span>仓库</span><input id="cfArcRepo" type="text" placeholder="luo/isad-classflow-2503408xx"></label>' +
        '<label class="cf-field"><span>分支</span><input id="cfArcBranch" type="text" value="' + DEFAULT_BRANCH + '"></label>' +
        '<label class="cf-field"><span>GitHub 令牌（Contents: write）</span><input id="cfArcToken" type="password" autocomplete="off" placeholder="ghp_… 或 github_pat_…"></label>' +
        '<p class="cf-sub">令牌只用于本次调用，不写入 localStorage，也不随归档文件上传；请勿提交任何 PAT 到仓库（一票否决项）。</p>' +
      "</details>" +
      '<div class="cf-arc-actions"><button type="button" class="cf-btn" id="cfArcCopy">提交到 GitHub</button>' +
      '<button type="button" class="cf-btn ghost" id="cfArcDownload">导出 JSON 包（离线落盘）</button></div>' +
      '<p class="cf-sub" id="cfArcStatus">尚未提交。</p>';
  }

  window.ClassFlowArchive = {
    BUNDLE_KIND: BUNDLE_KIND,
    collect: collect,
    build: build,
    toBundleJson: toBundleJson,
    downloadBundle: downloadBundle,
    commitBundle: commitBundle,
    open: open
  };
})();