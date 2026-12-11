/* ===========================================================
   ClassFlow Cloud · 师生双向互动数据层（v1.1）
   依赖：vendor/workbuddy-cloud-sdk.global.js（本地内置，CDN 兜底）
         classflow-core.js（纯函数：去重、教师口令哈希校验）
   说明：云端 SDK 不提供实时订阅，采用轮询实现秒级同步。
   v1.1 改动（对应 FR-05 / FR-06 / A2 / A3）：
     1. poll() 改为「串行 + 指数退避」调度：不会叠加定时器、
        上一轮未返回就不再发下一轮请求；连续失败上报给 UI 降级。
     2. 身份里记录 verifiedAt，教师角色 120 分钟后失效，需重新校验。
     3. 移除前端明文口令：只有 PBKDF2 哈希记录，校验走不可逆比对。
     4. 新增 fetchAllDanmaku / fetchRoomAnswers / fetchQuestionDetail /
        healthCheck，供答题统计（A4）与课堂数据归档（A5）使用。
   =========================================================== */
(function(){
  "use strict";

  /* publicConfig 来自云服务开通返回值，可直接随静态站点分发 */
  var CFG = {
    endpoint: "https://isad-classflow.app.workbuddy.host",
    oauthRelayBaseUrl: "https://www.workbuddy.cn/v2/as/genie-baas/oauth",
    publishableKey: "wbpk_toVO64kJ8hHUM8rxfKeMGi_DJbJQYTwlr8gceOzDv9EeggtRH553m6N",
    sdkLocal: "../vendor/workbuddy-cloud-sdk.global.js",
    sdkCdn: "https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js",
    defaultRoom: "ISAD",
    pollMs: 2000,
    pollMaxBackoffMs: 30000,
    teacherSessionMs: 120 * 60 * 1000,
    /* 教师口令只以 PBKDF2-HMAC-SHA256 记录形式存在（无明文、不可逆）。
       部署时用 `node tools/make-teacher-record.mjs <新口令>` 生成并替换本段。 */
    teacherAuth: {
      v: 1,
      kdf: "PBKDF2-SHA256",
      iter: 120000,
      salt: "cec477bd2474e09054ec295808f45d4b",
      hash: "d90e08127b5adab7efbbb7fa356e5e2f22b027ad2caf48a5dcaa0e581f08bb23"
    }
  };

  var ID_KEY = "isad_classflow_live_identity_v1";
  var state = {
    client: null,
    readyPromise: null,
    identity: null
  };

  function loadScript(src){
    return new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = src;
      s.onload = function(){ resolve(true); };
      s.onerror = function(){ reject(new Error("加载失败：" + src)); };
      document.head.appendChild(s);
    });
  }
  function ensureClient(){
    if(state.client) return Promise.resolve(state.client);
    if(state.readyPromise) return state.readyPromise;
    state.readyPromise = (window.WorkBuddyCloud
        ? Promise.resolve(true)
        : loadScript(CFG.sdkLocal).catch(function(){ return loadScript(CFG.sdkCdn); })
      ).then(function(){
        if(!window.WorkBuddyCloud || typeof window.WorkBuddyCloud.createWorkBuddyCloud !== "function"){
          throw new Error("云端 SDK 未就绪");
        }
        state.client = window.WorkBuddyCloud.createWorkBuddyCloud({
          endpoint: CFG.endpoint,
          oauthRelayBaseUrl: CFG.oauthRelayBaseUrl,
          publishableKey: CFG.publishableKey
        });
        return state.client;
      }).catch(function(e){
        state.readyPromise = null;
        throw e;
      });
    return state.readyPromise;
  }

  function unwrap(res){
    if(res && res.error) throw new Error(res.error.message || "云端请求失败");
    return (res && res.data) || [];
  }
  function trim(v){ return String(v == null ? "" : v).trim(); }
  function roomOf(){ return (state.identity && state.identity.room) || CFG.defaultRoom; }

  /* ---------------- 身份 ---------------- */
  function loadIdentity(){
    try {
      var raw = localStorage.getItem(ID_KEY);
      var obj = raw ? JSON.parse(raw) : null;
      if(!obj || !obj.role || !obj.nickname) return null;
      if(obj.role === "teacher" && !teacherSessionValid(obj)) return null;
      return obj;
    } catch(e){ return null; }
  }
  function teacherSessionValid(obj){
    if(obj.role !== "teacher") return true;
    var at = Number(obj.verifiedAt) || 0;
    return !!at && (Date.now() - at) < CFG.teacherSessionMs;
  }
  function setIdentity(role, room, nickname, meta){
    var m = meta || {};
    state.identity = {
      role: role === "teacher" ? "teacher" : "student",
      room: trim(room) || CFG.defaultRoom,
      nickname: trim(nickname) || "同学",
      verifiedAt: role === "teacher" ? (m.verifiedAt || Date.now()) : 0
    };
    try { localStorage.setItem(ID_KEY, JSON.stringify(state.identity)); } catch(e){}
    return state.identity;
  }
  function clearIdentity(){
    state.identity = null;
    try { localStorage.removeItem(ID_KEY); } catch(e){}
  }
  function isTeacher(){
    return !!state.identity && state.identity.role === "teacher" && teacherSessionValid(state.identity);
  }

  /* 教师口令：只在内存里做 PBKDF2 比对，不保存明文、不打印 */
  function checkTeacherCode(code){
    var CORE = window.ClassFlowCore;
    if(!CORE || typeof CORE.verifyTeacherCode !== "function"){
      return Promise.reject(new Error("classflow-core.js 未加载，无法校验教师口令"));
    }
    return CORE.verifyTeacherCode(code, CFG.teacherAuth).then(function(ok){
      if(!ok) throw new Error("教师口令不正确");
      return true;
    });
  }

  /* ---------------- 弹幕 ---------------- */
  function sendDanmaku(text){
    var id = state.identity;
    if(!id) return Promise.reject(new Error("请先进入课堂"));
    var content = trim(text).slice(0, 200);
    if(!content) return Promise.reject(new Error("弹幕内容不能为空"));
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku").insert({
        room: id.room, content: content, nickname: id.nickname, visible: true
      }).select("id, content, nickname, created_at");
    }).then(unwrap);
  }
  function fetchDanmaku(sinceId, limit){
    var n = parseInt(sinceId, 10) || 0;
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku")
        .select("id, room, content, nickname, visible, created_at")
        .eq("room", roomOf())
        .gt("id", n)
        .order("id", {ascending:true})
        .limit(Math.min(parseInt(limit, 10) || 50, 100));
    }).then(unwrap);
  }
  /* 归档用：整堂课的弹幕（增量游标之外的一次性全量） */
  function fetchAllDanmaku(limit){
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku")
        .select("id, room, content, nickname, visible, created_at")
        .eq("room", roomOf())
        .order("id", {ascending:true})
        .limit(Math.min(parseInt(limit, 10) || 500, 1000));
    }).then(unwrap);
  }
  function hideDanmaku(id){
    if(!isTeacher()) return Promise.reject(new Error("仅教师可隐藏弹幕"));
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku").update({visible:false}).eq("id", id).select("id, visible");
    }).then(unwrap);
  }

  /* ---------------- 题目 ---------------- */
  function publishQuestion(q){
    if(!isTeacher()) return Promise.reject(new Error("仅教师可发布题目"));
    var stem = trim(q.stem).slice(0, 500);
    if(!stem) return Promise.reject(new Error("题干不能为空"));
    var payload = {
      room: roomOf(),
      stem: stem,
      options: JSON.stringify((q.options || []).map(function(o){ return trim(o).slice(0, 120); }).filter(Boolean)),
      answer_index: parseInt(q.answer_index, 10) >= 0 ? parseInt(q.answer_index, 10) : 0,
      explanation: trim(q.explanation || "").slice(0, 500),
      published: true,
      updated_at: new Date().toISOString()
    };
    return ensureClient().then(function(c){
      return c.database.from("cf_questions").insert(payload).select("id, stem, options, published, created_at");
    }).then(unwrap);
  }
  function fetchQuestions(sinceId){
    var n = parseInt(sinceId, 10) || 0;
    return ensureClient().then(function(c){
      return c.database.from("cf_questions")
        .select("id, room, stem, options, published, created_at")
        .eq("room", roomOf())
        .eq("published", true)
        .gt("id", n)
        .order("id", {ascending:true})
        .limit(100);
    }).then(unwrap);
  }
  /* 答题统计与归档需要答案列；学生端因列级权限拿不到，此处容错降级 */
  function fetchQuestionDetail(id){
    return ensureClient().then(function(c){
      return c.database.from("cf_questions")
        .select("id, room, stem, options, answer_index, explanation, published, created_at")
        .eq("room", roomOf())
        .eq("id", parseInt(id, 10))
        .limit(1);
    }).then(function(rows){
      var list = unwrap(rows);
      if(list.length) return list[0];
      /* 无权限读取 answer_index 时退回公开列，由调用方显示「正确率不可用」 */
      return fetchQuestions(0).then(function(all){
        return all.filter(function(q){ return String(q.id) === String(id); })[0] || null;
      });
    });
  }
  function withdrawQuestion(id){
    if(!isTeacher()) return Promise.reject(new Error("仅教师可撤回题目"));
    return ensureClient().then(function(c){
      return c.database.from("cf_questions").update({published:false, updated_at:new Date().toISOString()}).eq("id", id).select("id, published");
    }).then(unwrap);
  }

  /* ---------------- 答卷 ---------------- */
  function submitAnswer(questionId, choice){
    if(!state.identity) return Promise.reject(new Error("请先进入课堂"));
    var qid = parseInt(questionId, 10);
    var idx = parseInt(choice, 10);
    if(!qid || idx < 0) return Promise.reject(new Error("作答无效"));
    return ensureClient().then(function(c){
      return c.database.from("cf_answers").insert({
        question_id: qid, room: roomOf(), display_name: state.identity.nickname, choice: idx
      }).select("id, question_id, choice, created_at");
    }).then(unwrap);
  }
  function fetchAnswers(questionId){
    return ensureClient().then(function(c){
      return c.database.from("cf_answers")
        .select("id, question_id, display_name, choice, created_at")
        .eq("room", roomOf())
        .eq("question_id", parseInt(questionId, 10))
        .order("id", {ascending:true})
        .limit(500);
    }).then(unwrap);
  }
  /* 归档用：整堂课的答卷（按题目批量拉取，避免全表扫描） */
  function fetchRoomAnswers(questions){
    var list = questions || [];
    return Promise.all(list.map(function(q){
      return fetchAnswers(q.id).then(function(rows){
        return rows.map(function(r){ r.question_id = q.id; return r; });
      }).catch(function(){ return []; });
    })).then(function(groups){
      return groups.reduce(function(a, b){ return a.concat(b); }, []);
    });
  }

  /* ---------------- 轮询调度（A2） ----------------
     - 串行：上一轮未 settle 前不再发新请求，杜绝定时器叠加；
     - 退避：连续失败按 2s→4s→8s… 退到 30s 上限，成功后立即复位；
     - 上报：onError / onRecover 让 UI 显示降级横幅；
     - kick()：页面重新可见或网络恢复时立刻补拉一次。
  ------------------------------------------------ */
  function poll(task, ms, hooks){
    var base = ms || CFG.pollMs;
    var h = hooks || {};
    var stopped = false, timer = null, running = false, fails = 0;

    function delay(){ return Math.min(base * Math.pow(2, fails), CFG.pollMaxBackoffMs); }

    function schedule(wait){
      if(stopped) return;
      clearTimeout(timer);
      timer = setTimeout(run, wait == null ? base : wait);
    }
    function run(){
      if(stopped || running) return;
      running = true;
      Promise.resolve().then(task).then(function(){
        var wasFailing = fails > 0;
        fails = 0;
        running = false;
        if(wasFailing && typeof h.onRecover === "function") h.onRecover();
        schedule(base);
      }).catch(function(err){
        fails++;
        running = false;
        if(typeof h.onError === "function") h.onError(err, fails);
        schedule(delay());
      });
    }
    run();

    return {
      stop: function(){
        stopped = true;
        clearTimeout(timer);
        timer = null;
      },
      kick: function(){
        if(stopped) return;
        fails = 0;
        schedule(0);
      },
      isRunning: function(){ return running; },
      failCount: function(){ return fails; }
    };
  }

  /* ---------------- 健康检查（运维监控用） ---------------- */
  function healthCheck(){
    var t0 = Date.now();
    return fetchDanmaku(0, 1).then(function(rows){
      return {ok:true, latencyMs: Date.now() - t0, rows: rows.length};
    }).catch(function(e){
      return {ok:false, latencyMs: Date.now() - t0, error: e.message};
    });
  }

  state.identity = loadIdentity();

  window.ClassFlowCloud = {
    config: CFG,
    ready: ensureClient,
    getIdentity: function(){ return state.identity; },
    setIdentity: setIdentity,
    clearIdentity: clearIdentity,
    isTeacher: isTeacher,
    checkTeacherCode: checkTeacherCode,
    sendDanmaku: sendDanmaku,
    fetchDanmaku: fetchDanmaku,
    fetchAllDanmaku: fetchAllDanmaku,
    hideDanmaku: hideDanmaku,
    publishQuestion: publishQuestion,
    fetchQuestions: fetchQuestions,
    fetchQuestionDetail: fetchQuestionDetail,
    withdrawQuestion: withdrawQuestion,
    submitAnswer: submitAnswer,
    fetchAnswers: fetchAnswers,
    fetchRoomAnswers: fetchRoomAnswers,
    healthCheck: healthCheck,
    poll: poll
  };
})();