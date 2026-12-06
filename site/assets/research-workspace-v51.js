/* Dashboard1 v51 — single product navigation.
 * Eight core views only. Legacy panels are MOVED (never cloned) into the view
 * that owns the same business question; unused static panels are hidden but
 * their DOM, APIs and data remain intact. No data/API/service is modified.
 */
(() => {
  'use strict';
  if (window.__rwApplied) return;
  window.__rwApplied = true;
  const nav = document.querySelector('nav.workspace-nav');
  const panels = document.getElementById('workspacePanels');
  if (!nav || !panels) return;
  const API = window.ASHARE_API_BASE || '';

  const VIEWS = [
    { id: 'cockpit', label: '研究驾驶舱' },
    { id: 'admission', label: '机会发现' },
    { id: 'industryAI', label: '产业研究' },
    { id: 'companyAI', label: '公司研究' },
    { id: 'aiCenter', label: 'AI研究中心' },
    { id: 'decisions', label: '决策审阅' },
    { id: 'verification', label: '跟踪验证' },
    { id: 'systemResearch', label: '系统与研究管理' },
  ];
  const LEGACY = {
    cockpit: ['panel-market'],
    admission: ['panel-opportunities'],
    industryAI: ['panel-industry'],
    companyAI: ['panel-research'],
    aiCenter: [],
    decisions: ['panel-recommendation'],
    verification: ['panel-tracking', 'panel-signalEvidence'],
    systemResearch: ['panel-system'],
  };
  const OPEN_BY_DEFAULT = new Set(['panel-opportunities', 'panel-industry', 'panel-research',
    'panel-recommendation', 'panel-tracking']);
  const PANEL_LABELS = {
    'panel-market': '市场环境明细（本地实时）',
    'panel-opportunities': '四策略机会明细（本地实时）',
    'panel-industry': '行业机会排序与产业景气明细（本地实时）',
    'panel-research': '个股数据库与六因素驱动明细（本地真实库）',
    'panel-recommendation': '个股推荐详情与证据链',
    'panel-tracking': '机会状态跟踪明细',
    'panel-signalEvidence': '历史信号实证（023 独立研究）',
    'panel-system': '数据采集、更新与服务状态',
  };
  const LINK_TO_VIEW = {
    signalEvidence: 'verification', recommendation: 'decisions', industry: 'industryAI',
    opportunities: 'admission', tracking: 'verification', research: 'companyAI',
    system: 'systemResearch', market: 'cockpit', ai: 'aiCenter',
  };

  const css = document.createElement('style');
  css.textContent = `
    .rw-view{display:none}.rw-view.active{display:block}
    .rw-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}
    .rw-details{border:1px solid var(--line);border-radius:10px;margin-top:14px;background:rgba(255,255,255,.01)}
    .rw-details>summary{cursor:pointer;padding:10px 14px;color:#b7d5ff;font-size:13px;font-weight:600}
    .rw-details>summary::marker{color:#68a7ff}
    .rw-details>.workspace-panel,.rw-details>.nav029-subpanel{display:block!important;border:0;padding:0 12px 12px}
    .rw-note{color:var(--muted);font-size:12px;margin:6px 0 12px}
    .rw-empty{border:1px dashed var(--line);border-radius:10px;padding:14px;color:var(--muted)}
  `;
  document.head.appendChild(css);

  /* 1. Inventory legacy panels, remove every legacy nav entry. */
  const inventory = new Map();
  Array.from(panels.querySelectorAll(':scope > section.workspace-panel')).forEach(p => {
    inventory.set(p.id, p);
    p.classList.remove('active');
  });
  Array.from(nav.querySelectorAll('button.workspace-tab')).forEach(b => b.remove());

  /* 2. Build the only visible workspace panel and eight first-level tabs. */
  const root = document.createElement('section');
  root.className = 'workspace-panel active';
  root.id = 'panel-researchWorkspace';
  root.innerHTML = '<div class="panel-heading"><h2>自主投资研究决策工作台</h2>' +
    '<span class="panel-caption">发现 → 研究 → 判断 → 审阅 → 验证；全部来自本地正式库与真实模型调用</span></div>' +
    '<div class="rw-head"><div class="nav029-subnav" role="tablist" aria-label="核心工作视图" style="margin:0;border:0;padding:0">' +
    VIEWS.map((v, i) => '<button type="button" class="nav029-subtab' + (i === 0 ? ' active' : '') +
      '" data-rwview="' + v.id + '" role="tab">' + v.label + '</button>').join('') +
    '</div><button type="button" id="rwRefresh" class="nav029-subtab">刷新数据</button></div>' +
    VIEWS.map((v, i) => '<div class="rw-view' + (i === 0 ? ' active' : '') + '" id="rw-view-' + v.id + '">' +
      '<div class="rw-body" id="rw-body-' + v.id + '"><div class="empty">正在读取真实数据…</div></div>' +
      '<div id="rw-legacy-' + v.id + '"></div></div>').join('');
  panels.insertBefore(root, panels.firstChild);

  /* 3. Adopt valuable legacy panels into the owning view; hide the rest. */
  VIEWS.forEach(v => {
    const host = document.getElementById('rw-legacy-' + v.id);
    (LEGACY[v.id] || []).forEach(id => {
      const p = inventory.get(id);
      if (!p || !host) return;
      p.classList.remove('workspace-panel', 'active');
      p.style.display = '';
      const box = document.createElement('details');
      box.className = 'rw-details';
      box.open = OPEN_BY_DEFAULT.has(id);
      const summary = document.createElement('summary');
      summary.textContent = PANEL_LABELS[id] || id;
      box.appendChild(summary);
      box.appendChild(p);
      host.appendChild(box);
      inventory.delete(id);
    });
  });
  inventory.forEach(p => {
    p.classList.remove('workspace-panel', 'active');
    p.style.display = 'none';
    p.setAttribute('aria-hidden', 'true');
  });

  /* 4. Own the navigation. Capture phase prevents the legacy activate() from
   *    toggling the old panel scheme after our switch. */
  const showView = id => {
    if (!VIEWS.some(v => v.id === id)) id = 'cockpit';
    nav.querySelectorAll('button[data-rwview]').forEach(b => b.classList.toggle('active', b.dataset.rwview === id));
    VIEWS.forEach(v => document.getElementById('rw-view-' + v.id).classList.toggle('active', v.id === id));
    RENDER[id]();
  };
  nav.addEventListener('click', e => {
    const b = e.target.closest('button[data-rwview]');
    if (!b || !nav.contains(b)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    showView(b.dataset.rwview);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, true);
  panels.addEventListener('click', e => {
    const a = e.target.closest('[data-open-panel]');
    if (!a) return;
    e.preventDefault(); e.stopImmediatePropagation();
    showView(LINK_TO_VIEW[a.dataset.openPanel] || 'cockpit');
  }, true);

  /* 5. Real data, no static snapshots. */
  const state = {};
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const json = x => { try { return JSON.stringify(x, null, 2); } catch (_) { return String(x); } };
  async function get(path) {
    const r = await fetch(API + path + (path.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  async function post(path, body) {
    const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const d = await r.json().catch(() => ({ detail: 'HTTP ' + r.status }));
    if (!r.ok) throw new Error(d.detail || ('HTTP ' + r.status));
    return d;
  }
  const card = (title, body, status) => '<div class="card" style="margin-bottom:12px"><div class="top"><b>' + esc(title) + '</b>' +
    (status ? '<span class="pill">' + esc(status) + '</span>' : '') + '</div><div style="margin-top:8px">' + body + '</div></div>';
  const kv = items => '<div class="grid">' + items.map(([k, v]) =>
    '<div class="card"><div class="k">' + esc(k) + '</div><div class="v small">' + esc(v ?? '—') + '</div></div>').join('') + '</div>';
  const table = (rows, cols) => (!rows || !rows.length) ? '<div class="rw-empty">当前无真实记录</div>' :
    '<div class="tablebox"><table><thead><tr>' + cols.map(c => '<th>' + esc(c[0]) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map(r => '<tr>' + cols.map(c => '<td>' + esc(typeof c[1] === 'function' ? c[1](r) : (r[c[1]] ?? '—')) + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
  const err = key => state[key] && state[key].error ? '<div class="k" style="color:#fca5a5">' + esc(state[key].error) + '</div>' : '';
  const sum = o => Object.values(o || {}).reduce((a, b) => a + Number(b || 0), 0);

  function cockpit() {
    const ai = state.ai || {}, model = state.model || {}, adm = state.admission || {};
    const tasks = state.tasks?.items || [], dec = state.decisions || {}, items = dec.items || [];
    const tracking = state.tracking || {}, m = state.market?.market_environment || {};
    const reason = (m.reasons || [])[0] || '—';
    const pending = items.filter(x => x.status === '重点观察' || x.status === '暂不推荐' && x.evidence_completeness === 'low');
    const recent = items.slice(0, 5);
    let html = card('今天市场在发生什么', kv([
      ['市场状态', m.regime || '—'], ['环境评分', m.score ?? '—'], ['分析日', state.market?.analysis_date || '—'],
      ['主要依据', reason.slice(0, 46)],
    ]), '本地实时');
    html += card('系统发现了什么 / 研究了什么', kv([
      ['机会已判定', sum(adm.counts)], ['自动进入研究', adm.counts?.auto_research || 0],
      ['待补证据', adm.counts?.pending_evidence || 0], ['研究任务', tasks.length],
      ['AI研判成功', ai.counts?.success || 0], ['AI研判失败', ai.counts?.error || 0],
    ]), '真实记录');
    html += card('系统得出了什么判断', table(recent.map(x => ({ code: x.code, name: x.stock_name, status: x.status,
      date: x.decision_date, logic: (x.core_logic || '').slice(0, 70) })),
      [['代码', 'code'], ['名称', 'name'], ['判断', 'status'], ['日期', 'date'], ['核心逻辑', 'logic']]) +
      '<p class="rw-note">决策分布：' + esc(json(dec.counts || {})) + '。正式推荐 ' + (dec.counts?.['正式推荐'] || 0) + ' 条。</p>');
    html += card('哪些事项需要人工审阅', pending.length ? table(pending.map(x => ({ code: x.code, name: x.stock_name,
      status: x.status, logic: (x.core_logic || '').slice(0, 70) })),
      [['代码', 'code'], ['名称', 'name'], ['状态', 'status'], ['待审逻辑', 'logic']]) :
      '<div class="rw-empty">当前没有标记为待人工审阅的研究结论。零待审不等于零风险。</div>');
    html += card('过去的判断验证得如何', kv([
      ['跟踪记录', (tracking.items || []).length],
      ['无未来数据', tracking.states?.no_future_data || 0],
      ['已成熟', tracking.states?.mature || 0],
      ['等待审阅', (tracking.items || []).filter(x => x.logic_state === 'awaiting_review').length],
    ]) + '<p class="rw-note">决策日 2026-12-06 晚于最新行情 2026-12-04，未成熟信号按 no_future_data 如实标记，不误报为故障。股价表现与投资逻辑验证分开记录。</p>');
    html += card('模型与运行边界', kv([
      ['全局策略', model.global_policy?.mode || '—'], ['DeepSeek', model.deepseek_configured ? '已配置' : '未配置'],
      ['本地模型', model.local_model || '—'], ['流水线', state.pipeline?.status || '—'],
    ]));
    return html + err('market') + err('admission') + err('tasks') + err('decisions') + err('tracking');
  }

  function admission() {
    const a = state.admission || {};
    const cfg = a.config || {};
    const rules = 'A 级机会 + 至少 ' + cfg.min_key_facts + ' 条事实 + ' + cfg.min_supporting_evidence +
      ' 条支撑证据 + ' + cfg.min_counter_evidence + ' 条反面证据 + ' + cfg.min_risks + ' 条风险；' +
      '须具备成立条件、失效条件、跟踪指标、因果链与财务覆盖。';
    let html = card('机会分级准入', kv([
      ['已判定', sum(a.counts)], ['自动研究', a.counts?.auto_research || 0],
      ['待补证据', a.counts?.pending_evidence || 0], ['拒绝', a.counts?.rejected || 0],
      ['单次上限', cfg.max_auto_per_run || 0], ['规则版本', a.rule_version || '—'],
    ]) + '<p class="rw-note">准入规则：' + esc(rules) + '。不为凑数降低证据门槛，允许零机会通过。</p>', '严格门槛');
    html += '<div class="toolbar"><button id="rwAdmRun">按现有证据重新判定</button><span class="k">只写分级结论，不制造机会</span></div><div id="rwAdmResult" class="k"></div>';
    setTimeout(() => {
      const b = document.getElementById('rwAdmRun');
      if (b) b.onclick = async () => {
        const el = document.getElementById('rwAdmResult');
        el.textContent = '正在判定…';
        try { const r = await post('/api/admission/run', {}); el.textContent = '已判定 ' + r.evaluated + ' 条：' + json(r.counts); await loadAll(); }
        catch (e) { el.textContent = '失败：' + e.message; }
      };
    }, 0);
    return html + err('admission');
  }

  function industryAI() {
    return card('产业研究边界', '<p class="rw-note">行业景气与产业链只展示本地正式库可核对的观测；无可靠数据的业务关系标注未知。当前高频行业观测覆盖有限，不用模拟数据填补。下方明细直接读取主库实时接口。</p>', '如实展示');
  }

  function companyAI() {
    const tasks = state.tasks?.items || [];
    let html = card('公司研究任务', table(tasks.map(t => ({ code: t.code, source: t.source_type, status: t.status,
      steps: (t.step_count ?? 0) + '/' + (t.max_steps ?? 0), model: t.model_used || '未调用' })),
      [['代码', 'code'], ['来源', 'source'], ['状态', 'status'], ['步骤', 'steps'], ['实际模型', 'model']]));
    html += '<div class="toolbar"><input id="rwCode" placeholder="如 sh.600188" style="min-width:200px">' +
      '<select id="rwMode"><option value="inherit">继承全局默认</option><option value="auto">auto</option><option value="local">local</option><option value="deepseek">deepseek</option></select>' +
      '<button id="rwRun">启动有限步骤研究</button></div><div id="rwRunResult" class="k"></div><div id="rwTaskDetail"></div>';
    setTimeout(() => {
      const b = document.getElementById('rwRun');
      if (b) b.onclick = async () => {
        const code = (document.getElementById('rwCode').value || '').trim();
        if (!code) { document.getElementById('rwRunResult').textContent = '请输入股票代码'; return; }
        const mode = document.getElementById('rwMode').value;
        document.getElementById('rwRunResult').textContent = '正在启动研究（步数与工具白名单受限）…';
        try {
          const r = await post('/api/research/task/run', { code, mode: mode === 'inherit' ? undefined : mode });
          document.getElementById('rwRunResult').textContent = '任务 ' + r.task_id + '：' + r.status + ' · 模型 ' + (r.model_used || '未调用');
          await loadAll(); showTask(r.task_id);
        } catch (e) { document.getElementById('rwRunResult').textContent = '失败：' + e.message; }
      };
      document.querySelectorAll('#rw-body-companyAI .tablebox tbody tr').forEach((tr, i) => {
        tr.style.cursor = 'pointer'; tr.onclick = () => tasks[i] && showTask(tasks[i].task_id);
      });
    }, 0);
    return html + err('tasks');
  }
  async function showTask(id) {
    const box = document.getElementById('rwTaskDetail'); if (!box) return;
    box.innerHTML = '<div class="empty">读取任务轨迹…</div>';
    try {
      const d = await get('/api/research/task/' + encodeURIComponent(id));
      box.innerHTML = card('任务 ' + id + ' · ' + d.status, '<pre class="k" style="white-space:pre-wrap">' +
        esc(json({ status: d.status, model: d.model_used, error: d.error, trace: d.trace })) + '</pre>');
    } catch (e) { box.innerHTML = '<div class="k" style="color:#fca5a5">' + esc(e.message) + '</div>'; }
  }

  function aiCenter() {
    const m = state.model || {}, ai = state.ai || {}, calls = m.recent_calls || [];
    let html = card('真实模型运行状态', kv([
      ['全局默认', m.global_policy?.mode || '—'], ['DeepSeek配置', m.deepseek_configured ? '已配置' : '未配置'],
      ['密钥来源', m.deepseek_key_source || '—'], ['本地模型', m.local_model || '—'],
      ['研判成功/失败', (ai.counts?.success || 0) + ' / ' + (ai.counts?.error || 0)],
      ['单次/每日上限', (m.budgets?.max_calls_per_task ?? '—') + ' / ' + (m.budgets?.daily_call_limit ?? '—')],
    ]) + '<p class="rw-note">密钥不进入前端、日志与公开文件。local 模式禁止调用 DeepSeek 且失败不降级；deepseek 模式失败不静默降级。</p>', '不暴露密钥');
    html += card('模型调用审计', table(calls.map(c => ({ time: c.selected_at, code: c.code || '—', task: c.task_type,
      mode: c.selection_mode, provider: c.provider, model: c.model, status: c.status,
      latency: (c.latency_ms ?? '—') + 'ms', reason: c.reason, error: c.error || '—' })),
      [['时间', 'time'], ['股票', 'code'], ['任务', 'task'], ['模式', 'mode'], ['提供方', 'provider'],
        ['模型', 'model'], ['状态', 'status'], ['耗时', 'latency'], ['理由', 'reason'], ['错误', 'error']]), calls.length + ' 条');
    html += '<div class="toolbar"><label class="k">全局默认</label><select id="rwModelMode">' +
      '<option value="auto">auto（balanced）</option><option value="local">local</option><option value="deepseek">deepseek</option></select>' +
      '<button id="rwModelSet">保存策略</button></div><div id="rwModelResult" class="k"></div>';
    setTimeout(() => {
      const b = document.getElementById('rwModelSet'); if (!b) return;
      b.onclick = async () => {
        try { const r = await post('/api/model/policy', { mode: document.getElementById('rwModelMode').value });
          document.getElementById('rwModelResult').textContent = '已保存：' + r.mode; await loadAll(); }
        catch (e) { document.getElementById('rwModelResult').textContent = '失败：' + e.message; }
      };
    }, 0);
    return html + err('model') + err('ai');
  }

  function decisions() {
    const d = state.decisions || {}, items = d.items || [];
    return card('决策审阅', '<p class="rw-note">正式推荐、重点观察、暂不推荐来自规则门槛与 AI 研判；历史决策不覆盖。下方明细可查看单只股票完整证据链、AI 逻辑与历史决策版本。</p>' +
      table(items.map(x => ({ code: x.code, name: x.stock_name, status: x.status, date: x.decision_date,
        logic: (x.core_logic || '').slice(0, 80) })),
        [['代码', 'code'], ['名称', 'name'], ['判断', 'status'], ['日期', 'date'], ['核心逻辑', 'logic']]),
      '真实决策 ' + items.length + ' 条') + err('decisions');
  }

  function verification() {
    const t = state.tracking || {}, items = t.items || [];
    return card('跟踪验证', '<p class="rw-note">3/6/12 周分别标记未成熟、无未来数据、无 K 线、待计算和已成熟；股价表现与投资逻辑验证分开记录。策略规则不会自动修改。</p>' +
      kv([['跟踪记录', items.length], ['无未来数据', t.states?.no_future_data || 0], ['已成熟', t.states?.mature || 0]]) +
      table(items.map(x => ({ code: x.code, status: x.status, date: x.decision_date, price: x.price_state,
        logic: x.logic_state, cycles: Object.entries(x.cycles || {}).map(([k, v]) => k + ':' + (v?.state || v)).join(' · ') })),
        [['代码', 'code'], ['判断', 'status'], ['日期', 'date'], ['价格状态', 'price'], ['逻辑状态', 'logic'], ['周期', 'cycles']]), '不误报未成熟') + err('tracking');
  }

  function systemResearch() {
    const p = state.pipeline || {}, tasks = state.tasks?.items || [];
    return card('研究编排状态', kv([
      ['流水线', p.status || '—'], ['数据截止', p.data_cutoff || '—'],
      ['最近运行', p.last_full_run_at || '—'], ['研究任务', tasks.length],
    ])) + card('任务与工具边界', table(tasks.map(t => ({ id: t.task_id, code: t.code, status: t.status,
      steps: (t.step_count ?? 0) + '/' + (t.max_steps ?? 0), tools: t.allowed_tools, model: t.model_used || '—' })),
      [['任务', 'id'], ['股票', 'code'], ['状态', 'status'], ['步骤', 'steps'], ['允许工具', 'tools'], ['模型', 'model']]), '幂等可恢复') +
      '<div class="toolbar"><button id="rwResume">恢复可重试任务</button></div><div id="rwResumeResult" class="k"></div>' +
      (() => { setTimeout(() => { const b = document.getElementById('rwResume'); if (!b) return;
        b.onclick = async () => { try { const r = await post('/api/research/tasks/resume', { limit: 5 });
          document.getElementById('rwResumeResult').textContent = '尝试恢复 ' + r.attempted + ' 个任务'; await loadAll(); }
          catch (e) { document.getElementById('rwResumeResult').textContent = '失败：' + e.message; } }; }, 0); return ''; })();
  }

  const RENDER = { cockpit, admission, industryAI, companyAI, aiCenter, decisions, verification, systemResearch };
  async function loadAll() {
    const calls = [['ai', '/api/ai/status'], ['model', '/api/model/status'], ['admission', '/api/admission/summary'],
      ['tasks', '/api/research/tasks?limit=100'], ['decisions', '/api/recommendation/list?limit=100'],
      ['tracking', '/api/decision-tracking/summary?limit=100'], ['pipeline', '/api/research-pipeline/status'],
      ['market', '/api/market/environment']];
    await Promise.all(calls.map(async ([k, url]) => { try { state[k] = await get(url); }
      catch (e) { state[k] = { error: e.message }; } }));
  }
  VIEWS.forEach(v => { RENDER[v.id] = () => {
    const body = document.getElementById('rw-body-' + v.id);
    if (!body) return;
    body.innerHTML = '<div class="empty">正在读取 ' + esc(v.label) + ' 的真实数据…</div>';
    Promise.resolve().then(() => { body.innerHTML = ({
      cockpit, admission, industryAI, companyAI, aiCenter, decisions, verification, systemResearch,
    }[v.id])(); });
  }; });
  document.getElementById('rwRefresh').onclick = async () => { await loadAll(); showView(root.dataset.current || 'cockpit'); };
  const originalShow = showView;
  window.__rwShowView = id => { root.dataset.current = id; originalShow(id); };
  root.dataset.current = 'cockpit';
  loadAll().then(() => window.__rwShowView('cockpit'));
})();
