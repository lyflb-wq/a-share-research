/* Dashboard1 自主 AI 投资研究决策系统 — 目标导航层。
 * 新面板全部读取本地后端真实 API；无静态假数据。历史面板保持可访问。
 */
(() => {
  'use strict';
  if (window.__autonomousResearchApplied) return;
  window.__autonomousResearchApplied = true;
  const nav = document.querySelector('nav.workspace-nav');
  const panels = document.getElementById('workspacePanels');
  if (!nav || !panels) return;
  const apiBase = window.ASHARE_API_BASE || '';
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = x => x == null ? '—' : (typeof x === 'number' ? (Math.abs(x) < 1 ? (x*100).toFixed(2)+'%' : x.toFixed(2)) : esc(x));
  const json = x => { try { return JSON.stringify(x, null, 2); } catch (_) { return String(x); } };
  async function get(path) {
    const r = await fetch(apiBase + path + (path.includes('?') ? '&' : '?') + 't=' + Date.now(), {cache:'no-store'});
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  const VIEWS = [
    {id:'cockpit', label:'研究驾驶舱'},
    {id:'admission', label:'机会发现'},
    {id:'industryAI', label:'产业研究'},
    {id:'companyAI', label:'公司研究'},
    {id:'aiCenter', label:'AI研究中心'},
    {id:'decisions', label:'决策审阅'},
    {id:'verification', label:'跟踪验证'},
    {id:'systemResearch', label:'系统与研究管理'},
  ];
  const navBtn = document.createElement('button');
  navBtn.type = 'button'; navBtn.className = 'workspace-tab'; navBtn.dataset.panel = 'cockpit';
  navBtn.textContent = '自主研究总览'; navBtn.style.fontWeight = '700';
  nav.insertBefore(navBtn, nav.firstChild);

  const wrap = document.createElement('section');
  wrap.className = 'workspace-panel'; wrap.id = 'panel-cockpit';
  wrap.innerHTML = '<div class="panel-heading"><h2>自主研究总览</h2>' +
    '<span class="panel-caption">系统研究与决策监督；全部来自本地正式库真实记录。历史面板仍在原导航中可访问。</span></div>' +
    '<div class="nav029-subnav" role="tablist" aria-label="自主研究视图">' +
    VIEWS.map((v,i)=>'<button type="button" class="nav029-subtab'+(i===0?' active':'')+'" data-arview="'+v.id+'" role="tab">'+esc(v.label)+'</button>').join('') +
    '</div><div id="ar-body" style="margin-top:12px"><div class="empty">正在读取真实研究状态…</div></div>';
  panels.insertBefore(wrap, panels.firstChild);

  wrap.querySelectorAll('[data-arview]').forEach(btn => btn.addEventListener('click', () => {
    wrap.querySelectorAll('[data-arview]').forEach(b => b.classList.toggle('active', b === btn));
    loadView(btn.dataset.arview);
  }));
  // Existing activate() shows panel-cockpit when its tab is clicked.
  navBtn.addEventListener('click', () => loadView('cockpit'));

  const state = {};
  async function loadAll() {
    const calls = [
      ['ai', '/api/ai/status'], ['model', '/api/model/status'],
      ['admission', '/api/admission/summary'], ['tasks', '/api/research/tasks?limit=100'],
      ['decisions', '/api/recommendation/list?limit=100'],
      ['tracking', '/api/decision-tracking/summary?limit=100'],
      ['pipeline', '/api/research-pipeline/status'],
      ['market', '/api/market/environment'],
    ];
    await Promise.all(calls.map(async ([key, url]) => {
      try { state[key] = await get(url); }
      catch (e) { state[key] = {error: e.message}; }
    }));
  }
  function card(title, body, status) {
    return '<div class="card" style="margin-bottom:12px"><div class="top"><b>'+esc(title)+'</b>'+
      (status?'<span class="pill">'+esc(status)+'</span>':'')+'</div><div style="margin-top:8px">'+body+'</div></div>';
  }
  function kv(items) {
    return '<div class="grid">'+items.map(([k,v])=>'<div class="card"><div class="k">'+esc(k)+'</div><div class="v small">'+esc(v??'—')+'</div></div>').join('')+'</div>';
  }
  function table(rows, cols) {
    if (!rows || !rows.length) return '<div class="empty">当前无真实记录</div>';
    return '<div class="tablebox"><table><thead><tr>'+cols.map(c=>'<th>'+esc(c[0])+'</th>').join('')+
      '</tr></thead><tbody>'+rows.map(r=>'<tr>'+cols.map(c=>'<td>'+esc(typeof c[1]==='function'?c[1](r):(r[c[1]]??'—'))+'</td>').join('')+'</tr>').join('')+
      '</tbody></table></div>';
  }
  function err(key) { return state[key] && state[key].error ? '<div class="k" style="color:#fca5a5">'+esc(state[key].error)+'</div>' : ''; }

  function viewCockpit() {
    const ai = state.ai||{}, model = state.model||{}, adm = state.admission||{};
    const tasks = state.tasks?.items||[], decisions = state.decisions||{}, tracking = state.tracking||{};
    const counts = decisions.counts||{};
    const taskStates = {}; tasks.forEach(t=>{taskStates[t.status]=(taskStates[t.status]||0)+1;});
    let html = card('系统自主研究驾驶舱',
      kv([
        ['市场环境', state.market?.market_environment?.regime || (state.market?.error?'接口异常':'—')],
        ['数据截止', state.market?.analysis_date || '—'],
        ['机会准入判定', adm.evaluated ?? '—'],
        ['自动进入研究', (adm.counts?.auto_research)||0],
        ['人工审阅', (adm.counts?.manual_review)||0],
        ['研究任务', tasks.length],
        ['推荐决策', Object.values(counts).reduce((a,b)=>a+Number(b||0),0)],
        ['待人工审阅', (counts?.['重点观察'])||0],
      ]), '真实本地库');
    html += card('任务状态', json(taskStates), Object.keys(taskStates).length?'正常':'无任务');
    html += card('模型与调用', kv([
      ['全局策略', model.global_policy?.mode||'—'],
      ['DeepSeek已配置', model.deepseek_configured?'是（密钥不展示）':'否'],
      ['本地模型', model.local_model||'—'],
      ['AI研判成功', (ai.counts?.success)||0],
      ['AI研判失败', (ai.counts?.error)||0],
      ['今日调用预算', model.budgets?.daily_call_limit??'—'],
    ]));
    html += card('决策状态分布', json(counts));
    html += card('验证成熟度', json(tracking.states||{}));
    return html + err('ai') + err('model') + err('admission') + err('tasks');
  }

  function viewAdmission() {
    const adm = state.admission||{};
    let html = card('机会分级准入',
      '<p class="panel-caption">高置信且证据完整才自动进入深度研究；其余保留人工审阅/待补证据/明确拒绝原因。不降低证据门槛，允许零机会通过。</p>' +
      kv([['规则版本', adm.rule_version||'—'],['已判定机会', adm.evaluated??'—'],
          ['自动研究', adm.counts?.auto_research||0],['人工审阅', adm.counts?.manual_review||0],
          ['待补证据', adm.counts?.pending_evidence||0],['拒绝', adm.counts?.rejected||0],
          ['单次自动上限', adm.max_auto_per_run??'—']]), '严格门槛');
    html += card('准入配置（可审计）', '<pre class="k" style="white-space:pre-wrap">'+esc(json(adm.config||{}))+'</pre>');
    html += '<div class="toolbar"><button id="arAdmRun">重新判定机会</button><span class="k">仅写分级结论，不制造机会</span></div><div id="arAdmResult" class="k" style="margin-top:8px"></div>';
    setTimeout(()=>{ const b=$('arAdmRun'); if(b) b.onclick = async () => {
      $('arAdmResult').textContent='正在按现有证据判定…';
      try { const r=await post('/api/admission/run',{}); $('arAdmResult').textContent='已判定 '+r.evaluated+' 条：'+json(r.counts); await loadAll(); }
      catch(e){ $('arAdmResult').textContent='失败：'+e.message; }
    }; },0);
    return html + err('admission');
  }

  function viewIndustry() {
    return card('产业研究', '<p class="panel-caption">行业景气与产业链研究只展示本地正式库可核对的观测；无可靠数据的业务关系一律标注未知。现有行业高频观测覆盖有限，不用模拟数据填补。</p>' +
      kv([['行业观测接口', '主库实时 /api/research/industry-dashboard'],['数据来源', '本地正式库'],['产业链推导', '仅证据支持的方向对照']]) , '如实展示') +
      '<div class="toolbar"><button id="arIndustryLoad">读取当前行业数据</button></div><div id="arIndustryBody" style="margin-top:8px"><div class="empty">点击读取主库实时行业数据</div></div>' +
      (()=>{ setTimeout(()=>{ const b=$('arIndustryLoad'); if(b) b.onclick=async()=>{
        $('arIndustryBody').innerHTML='<div class="empty">读取中…</div>';
        try { const d=await get('/api/research/industry-dashboard'); $('arIndustryBody').innerHTML='<pre class="k" style="white-space:pre-wrap">'+esc(json(d).slice(0,12000))+'</pre>'; }
        catch(e){ $('arIndustryBody').innerHTML='<div class="k" style="color:#fca5a5">'+esc(e.message)+'</div>'; }
      };},0); return ''; })();
  }

  function viewCompany() {
    const tasks = state.tasks?.items||[];
    const rows = tasks.map(t=>({code:t.code, source:t.source_type, status:t.status, steps:(t.step_count??0)+'/'+(t.max_steps??0), model:t.model_used||'未调用'}));
    return card('公司研究', '<p class="panel-caption">研究对象来自机会与人工验证，保留来源区别；每项研究任务有确定步骤、工具白名单和执行轨迹。</p>' +
      table(rows,[['代码','code'],['来源','source'],['状态','status'],['步骤','steps'],['实际模型','model']]),'真实任务') +
      '<div class="toolbar"><input id="arCompanyCode" placeholder="如 sh.600188" style="min-width:200px"><select id="arCompanyMode"><option value="inherit">继承全局默认</option><option value="auto">auto</option><option value="local">local</option><option value="deepseek">deepseek</option></select><button id="arCompanyRun">启动有限步骤研究</button></div><div id="arCompanyResult" class="k" style="margin-top:8px"></div><div id="arCompanyDetail" style="margin-top:8px"></div>' +
      (()=>{ setTimeout(()=>{
        document.querySelectorAll('#ar-body .tablebox tbody tr').forEach((tr,i)=>{ tr.style.cursor='pointer'; tr.onclick=()=>{ const t=tasks[i]; if(t) showTask(t.task_id); }; });
        const b=$('arCompanyRun'); if(b) b.onclick=async()=>{
          const code=($('arCompanyCode').value||'').trim(); if(!code){$('arCompanyResult').textContent='请输入股票代码';return;}
          const mode=$('arCompanyMode').value; $('arCompanyResult').textContent='正在启动研究任务（有上限，不会无限调用模型）…';
          try{ const r=await post('/api/research/task/run',{code,mode:mode==='inherit'?undefined:mode}); $('arCompanyResult').textContent='任务 '+r.task_id+' 状态：'+r.status+(r.model_used?' · 模型 '+r.model_used:'')+' · 缺口 '+(r.gaps?.length??0)+' 条'; await loadAll(); showTask(r.task_id); }
          catch(e){ $('arCompanyResult').textContent='失败：'+e.message; }
        };
      },0); return ''; })();
  }

  async function showTask(taskId) {
    const box=$('arCompanyDetail'); if(!box)return;
    box.innerHTML='<div class="empty">读取任务轨迹…</div>';
    try{ const d=await get('/api/research/task/'+encodeURIComponent(taskId));
      box.innerHTML=card('任务 '+taskId+' · '+d.status, '<pre class="k" style="white-space:pre-wrap">'+esc(json({status:d.status,model:d.model_used,error:d.error,planned_steps:d.planned_steps,allowed_tools:d.allowed_tools,trace:d.trace}))+'</pre>');
    }catch(e){box.innerHTML='<div class="k" style="color:#fca5a5">'+esc(e.message)+'</div>';}
  }

  function viewAiCenter() {
    const m = state.model||{}, ai=state.ai||{};
    const calls = m.recent_calls||[];
    let html = card('AI研究中心 · 真实运行状态', kv([
      ['全局默认策略', m.global_policy?.mode||'—'],
      ['DeepSeek配置', m.deepseek_configured?'已配置（仅显示状态）':'未配置'],
      ['密钥来源', m.deepseek_key_source||'—'],
      ['本地模型', m.local_model||'—'],
      ['DeepSeek模型', m.deepseek_model||'—'],
      ['AI研判成功/失败', (ai.counts?.success||0)+' / '+(ai.counts?.error||0)],
      ['单次调用上限', m.budgets?.max_calls_per_task??'—'],
      ['每日调用上限', m.budgets?.daily_call_limit??'—'],
      ['每日费用上限', (m.budgets?.daily_cost_limit_cny??'—')+' 元'],
    ]), '不暴露密钥');
    html += card('模型调用审计（真实记录）', table(calls.map(c=>({
      time:c.selected_at, code:c.code||'—', task:c.task_type, mode:c.selection_mode,
      provider:c.provider, model:c.model, status:c.status, latency:(c.latency_ms??'—')+'ms',
      reason:c.reason, cost:c.cost_cny==null?'—':c.cost_cny, error:c.error||'—'})),
      [['时间','time'],['股票','code'],['任务','task'],['模式','mode'],['提供方','provider'],['模型','model'],['状态','status'],['耗时','latency'],['选择理由','reason'],['费用','cost'],['错误','error']]), calls.length+' 条');
    html += '<div class="toolbar"><label class="k">全局默认</label><select id="arModelMode"><option value="auto">auto（balanced）</option><option value="local">local（禁用DeepSeek）</option><option value="deepseek">deepseek（不降级）</option></select><button id="arModelSet">保存策略</button></div><div id="arModelResult" class="k" style="margin-top:8px"></div>';
    html += card('AI研判记录', '<pre class="k" style="white-space:pre-wrap">'+esc(json({counts:ai.counts||{},prompt_version:ai.prompt_version,model_router_task_classes:m.task_classes||{}}))+'</pre>');
    setTimeout(()=>{ const b=$('arModelSet'); if(!b)return; b.onclick=async()=>{
      try{ const r=await post('/api/model/policy',{mode:$('arModelMode').value}); $('arModelResult').textContent='已保存：'+r.mode; await loadAll(); }
      catch(e){ $('arModelResult').textContent='失败：'+e.message; }
    }; },0);
    return html + err('model') + err('ai');
  }

  function viewDecisions() {
    const d = state.decisions||{}, items=d.items||[];
    const rows=items.map(x=>({code:x.code,name:x.stock_name||'—',status:x.status,
      date:x.decision_date, logic:(x.core_logic||'').slice(0,90), ai:x.ai_status||'—', completeness:x.evidence_completeness||'—'}));
    return card('决策审阅', '<p class="panel-caption">正式推荐、重点观察、暂不推荐均来自规则门槛与AI研判，历史决策不覆盖。点击行查看完整证据链。</p>' +
      table(rows,[['代码','code'],['名称','name'],['状态','status'],['日期','date'],['核心逻辑','logic'],['AI建议','ai'],['证据完整度','completeness']]),'真实决策') +
      '<div id="arDecisionDetail" style="margin-top:12px"></div>' +
      (()=>{ setTimeout(()=>{ document.querySelectorAll('#ar-body .tablebox tbody tr').forEach((tr,i)=>{
        tr.style.cursor='pointer'; tr.onclick=()=>{ const it=items[i]; if(!it)return;
          $('arDecisionDetail').innerHTML=card('决策证据链 · '+it.code,'<pre class="k" style="white-space:pre-wrap">'+esc(json(it))+'</pre>');
          get('/api/recommendation/detail/'+encodeURIComponent(it.code)).then(x=>{
            $('arDecisionDetail').innerHTML=card('决策证据链 · '+it.code,'<pre class="k" style="white-space:pre-wrap">'+esc(json(x).slice(0,16000))+'</pre>');
          }).catch(e=>{$('arDecisionDetail').innerHTML+='<div class="k" style="color:#fca5a5">'+esc(e.message)+'</div>';});
        };});},0); return ''; })();
  }

  function viewVerification() {
    const t=state.tracking||{}, items=t.items||[];
    const rows=items.map(x=>({code:x.code,status:x.status,date:x.decision_date,
      price:x.price_state, logic:x.logic_state,
      cycles:Object.entries(x.cycles||{}).map(([k,v])=>k+':'+(v?.state||v)).join(' · '),
      reviewed:x.reviewed_by||'—'}));
    return card('跟踪验证', '<p class="panel-caption">3/6/12周窗口分别标记未成熟、无未来数据、无K线、待计算和已成熟；股价表现与投资逻辑验证分开记录。策略规则不会自动修改。</p>' +
      kv([['观察周期', json(t.cycles||{})],['价格状态分布', json(t.states||{})]]) +
      table(rows,[['代码','code'],['决策','status'],['日期','date'],['价格状态','price'],['逻辑状态','logic'],['周期','cycles'],['审阅人','reviewed']]),'不误报未成熟');
  }

  function viewSystem() {
    const p=state.pipeline||{}, tasks=state.tasks?.items||[];
    return card('系统与研究管理', kv([
      ['流水线状态', p.status||'—'],['数据截止', p.data_cutoff||'—'],
      ['最近运行', p.recent_runs?.length||0],['研究任务数', tasks.length],
    ])) + card('研究任务（状态、工具白名单、步数）',
      table(tasks.map(t=>({id:t.task_id,code:t.code,source:t.source_type,status:t.status,
        steps:(t.step_count??0)+'/'+(t.max_steps??0),tools:t.allowed_tools,model:t.model_used||'—',error:t.error||'—'})),
        [['任务','id'],['股票','code'],['来源','source'],['状态','status'],['步骤','steps'],['允许工具','tools'],['模型','model'],['错误','error']]),'幂等可恢复') +
      '<div class="toolbar"><button id="arResume">恢复可重试任务</button><span class="k">只重试未耗尽步数的失败任务</span></div><div id="arResumeResult" class="k" style="margin-top:8px"></div>' +
      (()=>{ setTimeout(()=>{ const b=$('arResume'); if(b) b.onclick=async()=>{
        try{const r=await post('/api/research/tasks/resume',{limit:5}); $('arResumeResult').textContent='尝试恢复 '+r.attempted+' 个任务'; await loadAll();}
        catch(e){$('arResumeResult').textContent='失败：'+e.message;}
      };},0); return ''; })();
  }

  const RENDER = {cockpit:viewCockpit, admission:viewAdmission, industryAI:viewIndustry,
    companyAI:viewCompany, aiCenter:viewAiCenter, decisions:viewDecisions,
    verification:viewVerification, systemResearch:viewSystem};
  function loadView(id) {
    const body=$('ar-body'); if(!body)return;
    body.innerHTML='<div class="empty">正在读取 '+esc(id)+' 的真实数据…</div>';
    Promise.resolve().then(()=>{ body.innerHTML=(RENDER[id]||viewCockpit)(); });
  }
  async function post(path, body) {
    const r = await fetch(apiBase+path, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{})});
    const d = await r.json().catch(()=>({detail:'HTTP '+r.status}));
    if(!r.ok) throw new Error(d.detail||('HTTP '+r.status));
    return d;
  }
  loadAll().then(()=>{
    loadView('cockpit');
    // Keep the legacy AI pack status honest from real AI records.
    const el=$('aiPackMode');
    if(el && !el.dataset.done){
      el.dataset.done='1';
      const counts=(state.ai||{}).counts||{};
      el.textContent = (counts.success||0)>0
        ? '真实AI研判 '+counts.success+' 次 · 实际模型见AI研究中心'
        : ((state.model||{}).deepseek_configured?'API已配置 · 尚未研判':'未调用模型');
    }
  });
})();
