/* ===========================================================
   WorkBuddy Cloud SDK 的本地 Mock（仅用于离线演示与自动化验证）
   作用：用一个内存数据库实现 classflow-cloud.js 用到的
        createWorkBuddyCloud / database.from().insert|update|select
        .eq().gt().order().limit() 链式接口，从而在不碰线上生产
        数据的前提下，真实跑通 classflow-cloud.js 的计时代码。
   控制：window.MockCloud.fail(true|false) 模拟断网；
        window.MockCloud.stats() 读并发数（用于证明定时器不叠加）。
   =========================================================== */
(function(){
  "use strict";

  var tables = {cf_danmaku: [], cf_questions: [], cf_answers: []};
  var seq = {cf_danmaku: 100, cf_questions: 0, cf_answers: 1000};
  var state = {fail: false, latency: 120, inflight: 0, maxInflight: 0, total: 0, errors: 0};
  var log = [];

  function project(row, cols){
    if(!cols) return Object.assign({}, row);
    var out = {};
    String(cols).split(",").forEach(function(c){
      c = c.trim();
      if(c && c in row) out[c] = row[c];
    });
    return out;
  }
  function match(row, filters){
    return filters.every(function(f){
      if(f[0] === "eq") return String(row[f[1]]) === String(f[2]);
      if(f[0] === "gt") return Number(row[f[1]]) > Number(f[2]);
      return true;
    });
  }

  function Query(table, op, payload){
    this.table = table; this.op = op; this.payload = payload;
    this.filters = []; this.orderCol = null; this.asc = true; this.lim = null; this.cols = null;
  }
  Query.prototype.eq = function(c, v){ this.filters.push(["eq", c, v]); return this; };
  Query.prototype.gt = function(c, v){ this.filters.push(["gt", c, v]); return this; };
  Query.prototype.order = function(c, o){ this.orderCol = c; this.asc = !(o && o.ascending === false); return this; };
  Query.prototype.limit = function(n){ this.lim = n; return this; };
  Query.prototype.select = function(c){ if(c) this.cols = c; return this; };

  Query.prototype.run = function(){
    var self = this;
    state.total++;
    state.inflight++;
    state.maxInflight = Math.max(state.maxInflight, state.inflight);
    log.push({t: Date.now(), table: self.table, op: self.op, inflight: state.inflight});
    if(log.length > 500) log.shift();

    return new Promise(function(resolve, reject){
      setTimeout(function(){
        state.inflight--;
        if(state.fail){
          state.errors++;
          reject(new Error("模拟网络中断（MockCloud.fail=true）"));
          return;
        }
        var rows = tables[self.table] || [];
        if(self.op === "insert"){
          var id = ++seq[self.table];
          var rec = Object.assign({id: id, created_at: new Date().toISOString()}, self.payload);
          rows.push(rec);
          resolve({data: [project(rec, self.cols)]});
          return;
        }
        var sel = rows.filter(function(r){ return match(r, self.filters); });
        if(self.op === "update"){
          sel.forEach(function(r){ Object.assign(r, self.payload); });
          resolve({data: sel.map(function(r){ return project(r, self.cols); })});
          return;
        }
        if(self.orderCol){
          sel.sort(function(a, b){
            var x = a[self.orderCol], y = b[self.orderCol];
            if(x === y) return 0;
            return (x > y ? 1 : -1) * (self.asc ? 1 : -1);
          });
        }
        if(self.lim) sel = sel.slice(0, self.lim);
        resolve({data: sel.map(function(r){ return project(r, self.cols); })});
      }, state.latency);
    });
  };
  Query.prototype.then = function(res, rej){ return this.run().then(res, rej); };
  Query.prototype.catch = function(rej){ return this.run().catch(rej); };

  window.WorkBuddyCloud = {
    createWorkBuddyCloud: function(){
      return {
        database: {
          from: function(table){
            return {
              insert: function(payload){ return new Query(table, "insert", payload); },
              update: function(payload){ return new Query(table, "update", payload); },
              select: function(cols){ return new Query(table, "select").select(cols); }
            };
          }
        }
      };
    }
  };

  window.MockCloud = {
    tables: tables,
    fail: function(v){ state.fail = !!v; return state.fail; },
    latency: function(ms){ if(ms != null) state.latency = ms; return state.latency; },
    stats: function(){ return {inflight: state.inflight, maxInflight: state.maxInflight, total: state.total, errors: state.errors}; },
    resetStats: function(){ state.inflight = 0; state.maxInflight = 0; state.total = 0; state.errors = 0; log = []; },
    log: function(){ return log.slice(); },
    reset: function(){ tables.cf_danmaku.length = 0; tables.cf_questions.length = 0; tables.cf_answers.length = 0; seq = {cf_danmaku:100, cf_questions:0, cf_answers:1000}; }
  };
})();