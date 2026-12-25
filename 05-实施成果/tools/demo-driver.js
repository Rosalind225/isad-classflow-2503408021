/* ===========================================================
   demo-driver.js · 离线演示台的剧本脚本
   只调用公开入口（DOM 点击 / window.ClassFlowCloud），不碰内部函数，
   这样演示的就是真实用户路径。
   =========================================================== */
(function(){
  "use strict";

  var CODE = "ISAD-ClassFlow@2026";
  var SAMPLE = [
    "序号,学号,姓名,专业",
    "1,2503408001,张三,信息资源管理",
    "2,2503408002,李四,图书馆学",
    "3,2503408002,李四四,图书馆学",   /* 重复学号 */
    "4,2503408O03,王五,档案学",       /* 含字母 O，非法 */
    "5,2503408004,赵六,",             /* 专业为空 */
    "6,2503408005,,信息资源管理",     /* 缺姓名 */
    "7,2503408006,孙七,信息资源管理"
  ].join("\n");

  function $(s){ return document.querySelector(s); }
  function byId(id){ return document.getElementById(id); }
  function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
  function status(msg){ var el = byId("demoStatus"); if(el) el.textContent = msg; }
  function click(sel){ var el = $(sel); if(el) el.click(); return el; }

  function openTools(){
    var tools = byId("cfTools");
    if(!tools) return;
    if(tools.hidden) click("#cfToggle");
  }
  function closeModalIfOpen(){
    var m = byId("cfModal");
    if(m && !m.hidden) click('#cfModal [data-cf-modal="close"]');
  }

  /* ---------- 1. 名单导入 ---------- */
  async function importDemo(){
    try {
      window.localStorage.removeItem("isad_classflow_roster_v1");
      openTools();
      closeModalIfOpen();
      click('#cfDock [data-cf="roster"]');
      await sleep(120);
      var input = byId("cfInput");
      if(!input){ status("名单面板未打开，请手动点悬浮条「名单」。"); return; }
      input.value = SAMPLE;
      click("#cfParse");
      await sleep(200);
      status("已解析：请查看汇总条「成功 N 行 / 跳过 M 行」与标红行。");
    } catch(e){ status("步骤 1 出错：" + e.message); }
  }

  /* ---------- 2. 学生进入 + 弹幕 ---------- */
  async function studentDemo(){
    try {
      var cloud = window.ClassFlowCloud;
      cloud.clearIdentity();
      openTools();
      closeModalIfOpen();
      await enterViaUI("student", "张三");
      await cloud.sendDanmaku("老师，需求分析的产出是需求规格说明书吗？");
      await cloud.sendDanmaku("这题我选 A");
      await cloud.sendDanmaku("同上，选 A");
      status("学生已发 3 条弹幕；教师端稍后会收到（应无重复）。");
    } catch(e){ status("步骤 2 出错：" + e.message); }
  }

  async function enterViaUI(role, name, code){
    click('#cfDock [data-cf="live"]');
    await sleep(150);
    var sel = byId("cfLiveRole");
    if(!sel){ return; }             /* 已有身份，直接打开了面板 */
    sel.value = role;
    sel.dispatchEvent(new Event("change"));
    byId("cfLiveRoom").value = "ISAD";
    byId("cfLiveName").value = name;
    if(role === "teacher" && byId("cfTeacherCode")) byId("cfTeacherCode").value = code || CODE;
    var btn = $('[data-cf-modal="liveEnter"]');
    if(btn) btn.click();
    await sleep(400);
  }

  /* ---------- 3. 教师进入 + 发题 ---------- */
  async function teacherDemo(){
    try {
      var cloud = window.ClassFlowCloud;
      cloud.clearIdentity();
      openTools();
      closeModalIfOpen();
      await enterViaUI("teacher", "丁老师");
      if(!cloud.isTeacher()){ status("教师身份校验失败：请确认口令为 " + CODE); return; }
      var qs = [
        {stem: "需求分析阶段的核心产出是什么？",
         options: ["需求规格说明书", "项目计划", "测试报告", "用户手册"], answer_index: 0,
         explanation: "需求分析阶段的标志性产出是需求规格说明书（SRS）。"},
        {stem: "下列哪一项属于非功能需求？",
         options: ["学生发弹幕", "教师发布题目", "500 行名单解析耗时 ≤ 1 秒", "导出选课名单"],
         answer_index: 2, explanation: "性能指标属于非功能需求。"}
      ];
      for(var i = 0; i < qs.length; i++){ await cloud.publishQuestion(qs[i]); }
      await seedAnswers(cloud);
      /* 模拟 12 名学生作答结束后，身份切回教师，避免面板停在学生视角 */
      await cloud.setIdentity("teacher", "ISAD", "丁老师", {verifiedAt: Date.now()});
      await sleep(300);
      if(byId("cfLiveQuestionList")) await refreshPanel();
      status("已发布 2 道题并写入 12 名学生的模拟作答（含 1 次重复提交）。");
    } catch(e){ status("步骤 3 出错：" + e.message); }
  }

  async function seedAnswers(cloud){
    var names = ["张三", "李四", "王五", "赵六", "孙七", "周八", "吴九", "郑十", "冯一", "陈二", "褚三", "卫四"];
    var picks1 = [0, 0, 0, 1, 0, 2, 0, 0, 1, 0, 3, 0];
    var picks2 = [2, 2, 0, 2, 2, 2, 1, 2, 2, 2, 2, 3];
    for(var i = 0; i < names.length; i++){
      await cloud.setIdentity("student", "ISAD", names[i]);
      await cloud.submitAnswer(1, picks1[i]);
      await cloud.submitAnswer(2, picks2[i]);
    }
    await cloud.setIdentity("student", "ISAD", "张三");
    await cloud.submitAnswer(1, 3);        /* 张三重复提交，统计只取首次 */
  }
  async function refreshPanel(){
    /* 重新开一次教师面板，触发 refreshTeacherList 渲染 */
    closeModalIfOpen();
    await sleep(120);
    click('#cfDock [data-cf="live"]');
    await sleep(500);
  }

  /* ---------- 4. 答题统计 ---------- */
  async function statsDemo(){
    try {
      if(!window.ClassFlowCloud.isTeacher()){
        status("请先完成步骤 3（以教师身份进入）。");
        return;
      }
      openTools();
      if(!byId("cfLiveQuestionList")) await refreshPanel();
      var btn = $('#cfLiveQuestionList [data-stats]');
      if(!btn){ status("题目列表还没渲染，请再点一次步骤 3。"); return; }
      btn.click();
      await sleep(500);
      status("统计已出：注意正确率、重复提交计数与「导出统计 CSV」。");
    } catch(e){ status("步骤 4 出错：" + e.message); }
  }

  /* ---------- 5. 随机点名 ---------- */
  async function pickDemo(){
    try {
      openTools();
      if(!byId("cfPickBtn")) await refreshPanel();
      var b = byId("cfPickBtn");
      if(!b){ status("请先进入教师端。"); return; }
      b.click(); await sleep(120); b.click(); await sleep(120); b.click();
      status("已抽 3 轮，种子显示在面板里，任何人可用同一 seed 复算出同一结果。");
    } catch(e){ status("步骤 5 出错：" + e.message); }
  }

  /* ---------- 6. 归档 ---------- */
  async function archiveDemo(){
    try {
      if(!window.ClassFlowCloud.isTeacher()){ status("请先完成步骤 3。"); return; }
      openTools();
      if(!byId("cfArchiveBtn")) await refreshPanel();
      var b = byId("cfArchiveBtn");
      if(!b){ status("未找到归档入口。"); return; }
      b.click();
      await sleep(200);
      if(byId("cfArcLabel")) byId("cfArcLabel").value = "第14次课";
      click("#cfArcBuild");
      await sleep(700);
      status("归档预览已生成：可点「导出 JSON 包」，或填 owner/repo + 令牌直接提交。");
    } catch(e){ status("步骤 6 出错：" + e.message); }
  }

  /* ---------- 断网演示 ---------- */
  function failOn(){
    window.MockCloud.fail(true);
    status("已切断云端：请观察顶部降级横幅与失败次数；轮询仍在按退避重试。");
  }
  function failOff(){
    window.MockCloud.fail(false);
    status("已恢复：横幅应在下一次成功请求后自动收起。");
  }
  function resetAll(){
    if(!window.confirm("清空模拟云端数据并重新载入页面？")) return;
    window.MockCloud.reset();
    window.location.reload();
  }

  /* ---------- 监控面板 ---------- */
  function paintStats(){
    var s = window.MockCloud.stats();
    byId("mTotal").textContent = s.total;
    byId("mInflight").textContent = s.inflight;
    byId("mMax").textContent = s.maxInflight;
    byId("mErr").textContent = s.errors;
    var log = window.MockCloud.log().slice(-6).reverse();
    byId("mLog").textContent = log.map(function(x){
      var d = new Date(x.t);
      return [d.toTimeString().slice(0, 8), x.table, x.op, "inflight=" + x.inflight].join("  ");
    }).join("\n");
  }

  window.DEMO = {
    importDemo: importDemo, studentDemo: studentDemo, teacherDemo: teacherDemo,
    statsDemo: statsDemo, pickDemo: pickDemo, archiveDemo: archiveDemo,
    failOn: failOn, failOff: failOff, resetAll: resetAll
  };

  document.addEventListener("DOMContentLoaded", function(){
    /* 演示用：把轮询间隔调快点，便于观察；生产配置仍是 2000ms */
    if(window.ClassFlowCloud) window.ClassFlowCloud.config.pollMs = 1000;
    var map = {b1: importDemo, b2: studentDemo, b3: teacherDemo, b4: statsDemo, b5: pickDemo, b6: archiveDemo,
               bFail: failOn, bRecover: failOff, bReset: resetAll};
    Object.keys(map).forEach(function(id){
      var el = byId(id);
      if(el) el.addEventListener("click", function(){ map[id](); });
    });
    setInterval(paintStats, 500);
    status("演示台就绪：按 1→6 顺序点击即可。");
  });
})();