/* DEV_TASK_027 — dashboard views for finished research (023/024/025/026).
 * Adds five workspace tabs without changing existing renderers. All displayed
 * values come from /api/research/data/* (static JSON fallback); no research
 * conclusion is hard-coded in this file.
 */
(() => {
  'use strict';
  const API_BASE = window.ASHARE_API_BASE || '';
  const nav = document.querySelector('nav.workspace-nav');
  const panels = document.getElementById('workspacePanels');
  if (!nav || !panels) return;
  // DEV_TASK_028: idempotence guard. The script may be loaded twice after a
  // cache bust or by a future skin; never duplicate tabs, panels or listeners.
  if (document.getElementById('mount-industryRadar')) return;

  const esc2 = s => String(s ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num2 = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(Number(v))) ? '—' : Number(v).toFixed(d);
  const pct2 = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(Number(v))) ? '—' : (Number(v) > 0 ? '+' : '') + Number(v).toFixed(d) + '%';
  const pp2 = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(Number(v))) ? '—' : (Number(v) > 0 ? '+' : '') + Number(v).toFixed(d) + 'pp';
  const ic = v => (v === null || v === undefined || !Number.isFinite(Number(v))) ? '—' : Number(v).toFixed(3);
  const txt = v => (v === null || v === undefined || String(v).trim() === '') ? '—' : String(v);
  const reportLink = (id, label) => `<a class="res-link" href="./data/research/reports/${id}.md" target="_blank" rel="noopener">${esc2(label)} ↗</a>`;
  const taskReportId = (report) => {
    const m = String(report || '').match(/DEV_TASK_(\d+)/);
    return m ? 'report_' + m[1] : '';
  };
  // Generation time comes from the converted dataset manifest, not from a
  // hard-coded string. Manifests are read once during bootstrap.
  let convertedAt = '生成时间未知';
  const sourceLine = (extra) => `<div class="res-source">来源：${esc2(extra || '既有研究报告与结构化结果')} · 转换生成：${esc2(convertedAt)} · 证据分级：<span class="res-pill res-pill-blue">事实</span> 原始记录 / <span class="res-pill res-pill-amber">推断</span> 基于事实的解释 / <span class="res-pill res-pill-muted">假设</span> 未验证前提；缺失值保留为空，不显示为 0。</div>`;

  const tabs = [
    { id: 'industryRadar', label: '行业机会雷达', caption: '主库实时行业景气：按实时数据覆盖排序，不使用 025 静态快照' },
    { id: 'companyValidation', label: '候选个股验证', caption: '026 主板口径验证结果；非主板候选单列且不计入主板清单' },
    { id: 'signalEvidence', label: '历史信号实证', caption: '023：IC、分位收益与成本敏感性；历史能力不等于未来收益' },
    { id: 'industryData', label: '产业数据研究', caption: '主库实时指标：数据日、来源与较上期变化，不使用 024 静态快照' },
    { id: 'researchProgress', label: '研究进度', caption: '研究任务状态与投资机会状态严格区分' },
  ];
  tabs.forEach(t => {
    const b = document.createElement('button');
    b.className = 'workspace-tab'; b.type = 'button'; b.textContent = t.label; b.dataset.panel = t.id;
    nav.appendChild(b);
    const p = document.createElement('section');
    p.className = 'workspace-panel'; p.id = 'panel-' + t.id;
    p.innerHTML = `<div class="panel-heading"><h2>${esc2(t.label)}</h2><span class="panel-caption">${esc2(t.caption)}</span></div>` +
      `<div id="mount-${t.id}" class="res-mount"><div class="empty">正在读取研究数据…</div></div>`;
    panels.appendChild(p);
  });

  async function get(name) {
    try {
      const r = await fetch(API_BASE + '/api/research/data/' + name + '?t=' + Date.now(), { cache: 'no-store' });
      if (r.ok) return await r.json();
    } catch (_) { /* static fallback below */ }
    if (API_BASE) throw new Error(name + ' 数据接口不可用，不使用静态快照替代');
    const r2 = await fetch('./data/research/' + name + '.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r2.ok) throw new Error(name + ' 数据不可用');
    return r2.json();
  }
  async function getLive() {
    const r = await fetch(API_BASE + '/api/research/industry-dashboard?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('主库实时行业接口 HTTP ' + r.status);
    return r.json();
  }
  const mountError = (id, e) => {
    const h = document.getElementById('mount-' + id);
    if (h) h.innerHTML = '<div class="card res-error">研究数据读取失败：' + esc2(e.message) + '。请运行 scripts/research_dashboard_data_027.py 生成数据。</div>';
  };

  /* ---------- shared display helpers ---------- */
  const kpi = (label, value, hint = '') => `<div class="res-kpi"><span>${esc2(label)}</span><b>${esc2(value)}</b>${hint ? `<i>${esc2(hint)}</i>` : ''}</div>`;
  const kv = (k, v) => `<div class="res-kv"><span>${esc2(k)}</span><b>${esc2(v)}</b></div>`;
  const pill = (s, cls = '') => `<span class="res-pill ${cls}">${esc2(s)}</span>`;
  function barChart(rows) {
    if (!rows.length) return '<div class="empty">无可用数据</div>';
    const W = 680, left = 168, right = 34, rowH = 26, top = 12;
    const H = top * 2 + rows.length * rowH;
    const vals = rows.map(r => Number(r.value) || 0);
    const m = Math.max(0.02, Math.max(...vals.map(Math.abs)) * 1.1);
    const zx = left + (0 + m) / (2 * m) * (W - left - right);
    const bars = rows.map((r, i) => {
      const v = Number(r.value) || 0;
      const x = v < 0 ? left + (v + m) / (2 * m) * (W - left - right) : zx;
      const w = Math.abs(v) / (2 * m) * (W - left - right);
      return `<text x="${left - 8}" y="${top + i * rowH + 16}" text-anchor="end" fill="#c4d2e4" font-size="11">${esc2(r.label)}</text>` +
        `<rect x="${x.toFixed(1)}" y="${top + i * rowH + 5}" width="${Math.max(1, w).toFixed(1)}" height="13" rx="3" fill="${v < 0 ? '#68a7ff' : '#e8b85c'}"/>` +
        `<text x="${(v < 0 ? x - 5 : x + w + 5).toFixed(1)}" y="${top + i * rowH + 16}" fill="${v < 0 ? '#9cc6ff' : '#f0cf8b'}" font-size="11">${esc2(ic(v))}</text>`;
    }).join('');
    return `<svg class="res-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMin meet" role="img" aria-label="信号 IC 条形图">` +
      `<line x1="${zx}" y1="4" x2="${zx}" y2="${H - 6}" stroke="#6f8299" stroke-width="1"/>${bars}</svg>`;
  }
  function sparkline(points) {
    const arr = (points || []).filter(p => p && Number.isFinite(Number(p.v)));
    if (arr.length < 2) return '<div class="res-nodata">该指标无连续序列</div>';
    const W = 320, H = 76, pad = 6;
    const vs = arr.map(p => Number(p.v));
    const lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
    const pts = arr.map((p, i) => `${(pad + i / (arr.length - 1) * (W - 2 * pad)).toFixed(1)},${(H - pad - (Number(p.v) - lo) / span * (H - 2 * pad)).toFixed(1)}`).join(' ');
    return `<svg class="res-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="指标走势">` +
      `<polyline points="${pts}" fill="none" stroke="#79b5ff" stroke-width="1.8"/>` +
      `<circle cx="${W - pad}" cy="${(H - pad - (vs[vs.length - 1] - lo) / span * (H - 2 * pad)).toFixed(1)}" r="2.6" fill="#e8b85c"/></svg>` +
      `<div class="res-spark-meta">${esc2(arr[0].d)} → ${esc2(arr[arr.length - 1].d)} · ${num2(lo)} ~ ${num2(hi)}</div>`;
  }

  /* ---------- 1. industry radar ---------- */
  function renderIndustries(d) {
    const host = document.getElementById('mount-industryRadar');
    const rows = d.industries || [];
    const high = rows.filter(x => x.priority_025 === '高' || x.priority_025 === '中高').length;
    const head = `<div class="res-kpis">${kpi('进入排序行业', rows.length, '025 扫描')}${kpi('高/中高优先级', high, '025 评价')}` +
      `${kpi('有 026 复核证据', rows.filter(x => Object.keys(x.evidence_026 || {}).length).length, '仅复核过的行业')}` +
      `${kpi('有 024 产业数据', rows.filter(x => x.industry_data_024).length, '生猪/钢铁')}</div>` +
      `<div class="notice res-notice">行业分数和涨跌幅都不是投资机会本身。025 的 31/28/26 分按七个维度展开；026 的产业证据与 024 的产业数据逐条附在下方，只有实际复核过的行业才显示对应证据。024 目前仅覆盖生猪与钢铁，未覆盖本表排名靠前的有色/煤炭/AI 算力链，不能用其曲线为这些行业打分背书。行业表现使用成分股收益中位数，不使用行业指数涨幅排名；行末“主要风险”与“逻辑失效条件”必须与分数一起阅读。</div>`;
    const cards = rows.map((x, idx) => {
      const m = x.metrics || {};
      const ev = x.evidence_026 || {};
      const ch = x.industry_data_024;
      const evHtml = Object.keys(ev).length ? Object.entries(ev).map(([k, v]) => {
        const facts = (v.fact || []).map(f => `<li>${esc2(f.detail)}<span class="res-cite">${esc2(f.source)}</span></li>`).join('');
        return `<div class="res-evidence"><div class="res-evidence-top"><b>${esc2({ copper: '铜（矿端/冶炼端拆分）', aluminum: '铝（原铝/氧化铝拆分）', coal: '动力煤与焦煤', ai_compute: 'AI 算力链' }[k] || k)}</b>${pill(v.verdict || '待验证', 'res-pill-amber')}</div>` +
          `<div class="res-ev-cols"><div><span class="res-sub">核实事实（026 引用公开来源）</span><ul class="res-ul">${facts || '<li>—</li>'}</ul></div>` +
          `<div><span class="res-sub">本地计算 / 推断 / 待验证</span><ul class="res-ul">${(v.calc || []).concat(v.infer || [], v.hypothesis || []).map(s => `<li>${esc2(s)}</li>`).join('') || '<li>—</li>'}</ul></div></div></div>`;
      }).join('') : '<div class="res-nodata">026 未对该行业做产业逻辑复核；不补写推断。</div>';
      const chHtml = ch ? `<div class="res-evidence"><div class="res-evidence-top"><b>024 产业数据（${esc2(ch.industry)}）</b>${pill('数据时点：' + ch.latest_indicators?.[0]?.data_date, 'res-pill-blue')}</div>` +
        `<div class="res-kv-grid">${Object.entries(ch.derived || {}).slice(0, 8).map(([k, v]) => kv(k, num2(v, 3))).join('')}</div>` +
        `<ul class="res-ul">${(ch.interpretation || []).map(s => `<li>${esc2(s)}</li>`).join('')}</ul>` +
        `<div class="res-footnote">${esc2(ch.note || '')}</div></div>` : '';
      const comps = x.mainboard_companies || [];
      const score = Object.entries(x.score_breakdown || {}).map(([k, v]) =>
        `<div class="res-scorebar"><span>${esc2(k)}</span><i style="width:${Math.max(0, Math.min(100, Number(v) / 5 * 100))}%"></i><b>${esc2(v)}/5</b></div>`).join('');
      const links = [reportLink('report_025', '025 行业扫描报告')];
      if (Object.keys(ev).length) links.push(reportLink('report_026', '026 候选验证报告'));
      if (ch) links.push(reportLink('report_024', '024 产业数据报告'));
      return `<div class="res-card" data-card-ind="${idx}"><div class="res-card-head"><div><span class="res-rank">#${x.rank}</span><b class="res-title">${esc2(x.industry)}</b>${pill(x.priority_025 || '—', x.priority_025 === '高' ? 'res-pill-red' : 'res-pill-blue')}</div>` +
        `<div class="res-score">${esc2(x.score_total)}<small>/35</small></div></div>` +
        `<div class="res-kv-grid res-kv-compact">${kv('Q3 单季净利同比', pct2(m.q3_single_np_yoy_pct))}${kv('Q3 营收同比', pct2(m.q3_revenue_yoy_pct))}` +
        `${kv('26 周超额', pct2(m.ret_26w_excess_pct))}${kv('PE 3 年分位', pct2(m.pe_3y_pct))}${kv('样本数', txt(m.n_stocks))}</div>` +
        `<div class="res-direction">${esc2(x.fundamental_direction || '')}</div>` +
        `<div class="res-actions"><button type="button" class="res-toggle" data-toggle-ind="${idx}">展开评分证据与受益公司</button>${links.join('')}</div>` +
        `<div class="res-detail" id="ind-detail-${idx}" hidden><div class="res-grid2"><div><span class="res-sub">评分构成（025 原始维度分）</span>${score}</div>` +
        `<div><span class="res-sub">行业量化面板（025 本地计算）</span><div class="res-kv-grid">${kv('Q3 累计净利同比', pct2(m.q3_cum_np_yoy_pct))}${kv('毛利率同比变化', pp2(m.q3_gross_margin_delta_pp))}${kv('经营现金流/营收', pct2(m.cfo_to_revenue_pct))}${kv('13 周超额', pct2(m.ret_13w_excess_pct))}${kv('26 周上涨广度', pct2(m.ret_26w_breadth_pct))}${kv('龙头-成分差', pp2(m.ret_26w_leader_gap_pp))}${kv('PE 中位数', num2(m.pe_median))}${kv('PB 3 年分位', pct2(m.pb_3y_pct))}</div></div></div>` +
        `<div class="res-sub res-sep">产业逻辑复核（事实 / 计算 / 推断分层）</div>${evHtml}${chHtml}` +
        `<div class="res-sub res-sep">主板受益/受损公司（026 验证口径，仅主板）</div>` +
        (comps.length ? `<table class="res-table"><thead><tr><th>公司</th><th>板块</th><th>结论</th><th>Q3 同比</th><th>Q3 环比</th><th>PE 3 年分位</th><th>26 周</th></tr></thead><tbody>${comps.map(c =>
          `<tr><td>${esc2(c.name)} <span class="code">${esc2(c.display_code || c.code)}</span></td><td>${esc2(c.board)}</td><td>${esc2(c.final_verdict)}</td>` +
          `<td class="${Number(c.q3_np_yoy_pct) < 0 ? 'down' : 'up'}">${pct2(c.q3_np_yoy_pct)}</td><td>${pct2(c.q3_np_qoq_pct)}</td><td>${pct2(c.pe_3y_pct)}</td><td>${pct2(c.ret_26w_pct)}</td></tr>`).join('')}</tbody></table>` : '<div class="res-nodata">026 未向该行业映射主板公司。</div>') +
        `<div class="res-grid2 res-sep"><div><span class="res-sub">主要风险</span><div class="res-para">${esc2(x.key_risk || '')}</div></div><div><span class="res-sub">逻辑失效条件</span><div class="res-para">${esc2(x.invalidation || '')}</div></div></div>` +
        `<div class="res-footnote">025 证据来源：${esc2(x.evidence_source_025 || '')} · 数据截面：${esc2(x.as_of || '')}</div></div></div>`;
    }).join('');
    host.innerHTML = head + cards + sourceLine(d.as_of + '；025 排序表 / 026 证据 JSON / 024 独立产业库');
    host.querySelectorAll('[data-toggle-ind]').forEach(btn => btn.addEventListener('click', () => {
      const box = document.getElementById('ind-detail-' + btn.dataset.toggleInd);
      if (!box) return;
      box.hidden = !box.hidden;
      btn.textContent = box.hidden ? '展开评分证据与受益公司' : '收起证据';
    }));
  }

  /* ---------- 2. candidate companies ---------- */
  function verdictClass(v) {
    if (String(v).startsWith('机会成立')) return 'res-pill-green';
    if (String(v).startsWith('证伪') || String(v).startsWith('排除')) return 'res-pill-red';
    if (String(v).startsWith('待验证')) return 'res-pill-amber';
    return 'res-pill-muted';
  }
  function renderCompanies(d) {
    const host = document.getElementById('mount-companyValidation');
    const list = d.mainboard || [], excluded = d.excluded || [];
    const counts = list.reduce((a, c) => { const k = String(c.final_verdict).split('（')[0]; a[k] = (a[k] || 0) + 1; return a; }, {});
    const head = `<div class="res-kpis">${kpi('主板候选', d.mainboard_count, '沪主板 + 深主板')}${kpi('非主板排除', d.excluded_count, '不计入主板清单')}` +
      `${kpi('机会成立', counts['机会成立'] || 0, '可进入 020')}${kpi('待验证', list.filter(x => String(x.final_verdict).startsWith('待验证')).length, '证据待补')}</div>` +
      `<div class="res-notice notice">主板口径：仅上交所主板与深交所主板（含原中小板）。创业板/科创板/北交所公司不进入主板候选；非主板对象在页面底部单列，仅保留研究记录。所有候选在 019 机会表均无记录；DEV_TASK_030 已通过独立 sub- 研究对象身份接入 020/021：仅 600188 生成正式报告并登记跟踪（状态为继续观察，煤价预期差仍待验证），其余候选保持待研究或不符合准入，不生成平行报告。</div>`;
    const industries = [...new Set(list.map(x => x.industry))];
    const filters = `<div class="res-toolbar"><input id="cvQuery" placeholder="搜索代码或名称"><select id="cvIndustry"><option value="">全部行业</option>${industries.map(i => `<option>${esc2(i)}</option>`).join('')}</select>` +
      `<select id="cvVerdict"><option value="">全部结论</option>${Object.keys(counts).map(k => `<option>${esc2(k)}</option>`).join('')}</select><span class="panel-caption" id="cvCount"></span></div>`;
    const rowsHtml = list.map((c, i) => {
      const f = c.financials || {}, v = c.valuation || {}, p = c.price || {};
      return `<tr data-comp="${i}" class="res-row"><td><b>${esc2(c.name)}</b><span class="code">${esc2(c.display_code)}</span></td><td>${esc2(c.industry)}</td>` +
        `<td>${pill(c.final_verdict, verdictClass(c.final_verdict))}</td><td>${esc2(c.evidence_grade)}</td>` +
        `<td class="${Number(f.q3_parent_np_yoy_pct) < 0 ? 'down' : 'up'}">${pct2(f.q3_parent_np_yoy_pct)}</td><td>${pct2(f.q3_parent_np_qoq_pct)}</td>` +
        `<td>${num2(f.q3_cfo_yi, 1)}</td><td>${pct2(v.pe_3y_pct)}</td><td>${pct2(p.ret_26w_pct)}</td></tr>`;
    }).join('');
    const details = list.map((c, i) => {
      const f = c.financials || {}, v = c.valuation || {}, p = c.price || {}, h = c.handoff || {}, b = f.balance;
      return `<div class="res-detail" id="comp-detail-${i}" hidden><div class="res-grid2"><div><span class="res-sub">经营与财务（026 / 025 口径）</span><div class="res-kv-grid">` +
        `${kv('Q3 营收', num2(f.q3_revenue_yi, 1) + ' 亿')}${kv('Q3 营收同比', pct2(f.q3_revenue_yoy_pct))}${kv('Q3 归母净利', num2(f.q3_parent_np_yi, 1) + ' 亿')}` +
        `${kv('Q3 归母同比', pct2(f.q3_parent_np_yoy_pct))}${kv('Q3 归母环比', pct2(f.q3_parent_np_qoq_pct))}${kv('毛利率（累计）', pct2(f.gross_margin_cum_pct))}` +
        `${kv('净利率（累计）', pct2(f.net_margin_cum_pct))}${kv('经营现金流', num2(f.q3_cfo_yi, 1) + ' 亿')}${kv('资本开支', num2(f.q3_capex_yi, 1) + ' 亿')}` +
        `${kv('现金流/营收（累计）', pct2(f.cfo_to_revenue_cum_pct))}${kv('资产总额', b ? num2(b.total_assets_yi, 1) + ' 亿' : '—')}${kv('资产负债率', b ? pct2(b.debt_ratio_pct) : '—')}</div>` +
        `${b ? `<div class="res-footnote">${esc2(b.source)}</div>` : ''}</div>` +
        `<div><span class="res-sub">估值、股价与业务关联</span><div class="res-kv-grid">${kv('PE-TTM', num2(v.pe_ttm))}${kv('估值日期', txt(v.pe_date))}${kv('PE 3 年分位', pct2(v.pe_3y_pct))}${kv('PB-MRQ', num2(v.pb_mrq))}` +
        `${kv('13 周涨跌', pct2(p.ret_13w_pct))}${kv('26 周涨跌', pct2(p.ret_26w_pct))}</div>` +
        `<div class="res-para res-sep"><b>受益逻辑：</b>${esc2(c.business_benefit || '')}<br><b>业务依据：</b>${esc2(c.business_evidence_source || '')}<br>` +
        `<b>025 原始逻辑：</b>${esc2(c.benefit_logic_025 || '')}<br><b>市场定价：</b>${esc2(c.market_pricing || '')}<br><b>估值判断：</b>${esc2(c.valuation_view || '')}</div></div></div>` +
        `<div class="res-grid2 res-sep"><div><span class="res-sub">待验证事项（026 交接清单）</span><ul class="res-ul">${(h.to_verify || []).map(s => `<li>${esc2(s)}</li>`).join('') || '<li>交接清单未单独列出；见下方 026 报告。</li>'}</ul>` +
        `<div class="res-para"><b>交接状态：</b>${esc2(h.tier || '未在交接清单单列')} ${h.handoff_reason ? '· ' + esc2(h.handoff_reason) : ''}</div></div>` +
        `<div><span class="res-sub">反面证据与风险</span><div class="res-para">${esc2(c.main_risk || '')}</div><div class="res-para">${esc2(c.note || '')}</div>` +
        `<div class="res-footnote">在 019 机会表：${c.in_019_opportunity ? '已存在' : '无记录；030 后以 sub- 研究对象身份进入正式流程，状态见「个股研究 → 025/026 研究流转」'} · 上市状态：${esc2(c.listing_status)}</div>` +
        `<div class="res-links">${reportLink('report_026', '026 验证报告')}${reportLink('handoff_026', '026 交接清单')}</div></div></div></div>`;
    }).join('');
    const excludedHtml = excluded.map(c => `<tr><td>${esc2(c.name)} <span class="code">${esc2(c.display_code)}</span></td><td>${esc2(c.board)}</td>` +
      `<td>${esc2(c.final_verdict)}</td><td>${esc2(c.handoff?.handoff_reason || c.note || '')}</td></tr>`).join('');
    host.innerHTML = head + filters + `<div class="tablebox"><table class="res-table"><thead><tr><th>公司</th><th>行业</th><th>结论</th><th>证据等级</th><th>Q3 同比</th><th>Q3 环比</th><th>经营现金流(亿)</th><th>PE 分位</th><th>26 周</th></tr></thead><tbody id="cvBody">${rowsHtml}</tbody></table></div>` +
      `<div id="cvDetails">${details}</div>` +
      `<div class="res-sub res-sep">非主板候选（仅保留研究记录，不进入主板清单）</div>` +
      `<div class="tablebox"><table class="res-table"><thead><tr><th>公司</th><th>实际板块</th><th>结论</th><th>排除原因</th></tr></thead><tbody>${excludedHtml}</tbody></table></div>` +
      sourceLine(d.scope_note + '；' + (d.data_correction || ''));
    const q = document.getElementById('cvQuery'), selI = document.getElementById('cvIndustry'), selV = document.getElementById('cvVerdict'), cnt = document.getElementById('cvCount');
    const apply = () => {
      const kw = (q.value || '').trim().toLowerCase(), ind = selI.value, vd = selV.value;
      let shown = 0;
      list.forEach((c, i) => {
        const tr = document.querySelector(`#cvBody tr[data-comp="${i}"]`);
        if (!tr) return;
        const ok = (!kw || (c.name + c.display_code + c.code).toLowerCase().includes(kw)) && (!ind || c.industry === ind) &&
          (!vd || String(c.final_verdict).startsWith(vd));
        tr.hidden = !ok; if (ok) shown++;
      });
      cnt.textContent = '显示 ' + shown + ' / ' + list.length + ' 家（点击行展开证据）';
    };
    [q, selI, selV].forEach(el => el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', apply));
    apply();
    host.querySelectorAll('#cvBody tr[data-comp]').forEach(tr => tr.addEventListener('click', () => {
      const box = document.getElementById('comp-detail-' + tr.dataset.comp);
      if (!box) return;
      const opening = box.hidden;
      host.querySelectorAll('#cvDetails .res-detail').forEach(x => { x.hidden = true; });
      box.hidden = !opening;
      if (opening) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }));
  }

  /* ---------- 3. signal validation ---------- */
  function renderSignals(d) {
    const host = document.getElementById('mount-signalEvidence');
    const m = d.meta || {}, sig = d.signals || [];
    const horizons = [...new Set(sig.map(x => x.horizon))];
    const head = `<div class="res-kpis">${kpi('观察截面', m.observation_dates?.count ?? '—', m.observation_dates?.first + ' ~ ' + m.observation_dates?.last)}${kpi('样本区间', (m.data_range || []).join(' ~ '), (m.sessions ?? '—') + ' 个交易日')}` +
      `${kpi('股票-周观测', sig.length ? Number(sig[0].n_stock_obs || 0).toLocaleString() : '—', '单周期口径')}${kpi('信号 × 周期', sig.length, (m.n_signals ?? '—') + ' 信号 × ' + horizons.length + ' 周期')}</div>` +
      `<div class="res-notice notice">${esc2(d.warning || '历史统计结果仅描述样本内规律。')} IC 是统计相关性，不是未来收益保证；“展示分类”只是按 IC 与 Newey-West t 值的机械阈值标注，不构成交易建议。事实为 023 原始统计，推断为对样本内规律的解释，样本外可延续性未验证。</div>`;
    const controls = `<div class="res-toolbar"><label class="k">考察周期 <select id="sigHorizon">${horizons.map(h => `<option value="${h}" ${h === '12w' ? 'selected' : ''}>${h}</option>`).join('')}</select></label>` +
      `<label class="k">排序 <select id="sigSort"><option value="ic">IC 从高到低</option><option value="abs">按 |IC| 排序</option><option value="name">按信号名称</option></select></label></div>`;
    host.innerHTML = head + controls + `<div id="sigBody"></div>` +
      `<div class="res-sub res-sep">019 机构资金代理触发（事件研究，非真实机构持仓）</div><div class="tablebox"><table class="res-table"><thead><tr><th>周期</th><th>每周触发数</th><th>触发组毛收益</th><th>未触发组</th><th>相对超额</th><th>跑赢周占比</th></tr></thead><tbody>` +
      (d.flow_trigger || []).map(f => `<tr><td>${esc2(f.horizon)}</td><td>${num2(f.mean_hits_per_week, 0)}</td><td>${pct2(f.hit_gross_pct)}</td><td>${pct2(f.nonhit_gross_pct)}</td><td class="down">${pct2(f.hit_excess_pct)}</td><td>${f.weeks_hit_beats_universe == null ? '—' : pct2(f.weeks_hit_beats_universe)}</td></tr>`).join('') +
      `</tbody></table></div><div class="res-footnote">023 结构化结果未提供“跑赢周占比”，该列保留为“—”，不按 0 展示；资金触发为事件研究，不是真实机构持仓。</div><div class="res-sub res-sep">研究局限</div><ul class="res-ul">${(d.limitations || []).map(s => `<li>${esc2(s)}</li>`).join('')}</ul>` +
      sourceLine('023 信号汇总 / 分位收益 / 成本敏感性 / 稳健性检验');
    const body = document.getElementById('sigBody');
    const draw = () => {
      const h = document.getElementById('sigHorizon').value, sort = document.getElementById('sigSort').value;
      let rows = sig.filter(x => x.horizon === h);
      rows = rows.slice().sort((a, b) => sort === 'name' ? a.signal.localeCompare(b.signal) : sort === 'abs' ? Math.abs(b.mean_ic) - Math.abs(a.mean_ic) : b.mean_ic - a.mean_ic);
      const table = rows.map((r, i) => {
        const cls = (r.mean_ic < -0.03 && r.ic_tstat_nw < -2) ? 'res-pill-blue' : (r.mean_ic > 0.02 && r.ic_tstat_nw > 2) ? 'res-pill-amber' : 'res-pill-muted';
        const label = cls === 'res-pill-blue' ? '负向预测' : cls === 'res-pill-amber' ? '正向候选' : '弱/不稳定';
        return `<tr data-sig="${i}" class="res-row"><td>${esc2(r.signal)}</td><td>${pill(label, cls)}</td><td>${ic(r.mean_ic)}</td><td>${num2(r.ic_tstat_nw, 2)}</td>` +
          `<td>${pct2(r.ic_positive_week_ratio * 100)}</td><td>${pct2(r.q5_minus_q1_pct)}</td><td>${pct2(r.q5_excess_pct)}</td><td>${r.n_weeks}</td></tr>`;
      }).join('');
      const detail = rows.map((r, i) => {
        const st = (d.stability_by_year || []).filter(x => x.signal === r.signal && x.horizon === h);
        return `<div class="res-detail" id="sig-detail-${i}" hidden><div class="res-grid2"><div><span class="res-sub">信号定义（023 原口径）</span><div class="res-para">${esc2(r.definition || '—')}</div>` +
          `<div class="res-kv-grid">${kv('中位 IC', ic(r.median_ic))}${kv('Q5 超额', pct2(r.q5_excess_pct))}${kv('Q5 正收益比例', pct2(r.q5_positive_ratio * 100))}${kv('Q5-Q1 正周占比', pct2(r.q5_excess_positive_ratio * 100))}</div></div>` +
          `<div><span class="res-sub">分位组未来收益</span><table class="res-table"><thead><tr><th>分位</th><th>平均毛收益</th><th>平均超额</th><th>正收益比例</th></tr></thead><tbody>` +
          (r.quantiles || []).map(q => `<tr><td>Q${q.quintile}</td><td class="${Number(q.mean_gross_pct) < 0 ? 'down' : 'up'}">${pct2(q.mean_gross_pct)}</td><td>${pct2(q.mean_excess_pct)}</td><td>${pct2(q.positive_ratio * 100)}</td></tr>`).join('') + `</tbody></table></div></div>` +
          `<div class="res-grid2 res-sep"><div><span class="res-sub">交易成本敏感性（Q5 净超额）</span><div class="res-kv-grid">${(r.cost_sensitivity || []).map(c => kv(c.cost, pct2(c.net_q5_excess_pct))).join('')}</div></div>` +
          `<div><span class="res-sub">分年度稳定性</span><div class="res-kv-grid">${st.map(s => kv(s.year + ' 年（' + s.n_weeks + ' 周）', ic(s.mean_ic))).join('') || '<span class="res-nodata">无记录</span>'}</div></div></div></div>`;
      }).join('');
      body.innerHTML = `<div class="res-chartcard"><span class="res-sub">${esc2(h)} 平均周度 Spearman IC（负值为反向预测）</span>${barChart(rows.map(r => ({ label: r.signal, value: r.mean_ic })))}</div>` +
        `<div class="tablebox"><table class="res-table"><thead><tr><th>信号</th><th>展示分类</th><th>平均 IC</th><th>NW t</th><th>IC 为正周占比</th><th>Q5-Q1</th><th>Q5 超额</th><th>周数</th></tr></thead><tbody>${table}</tbody></table></div>` +
        `<div id="sigDetails">${detail}</div>`;
      body.querySelectorAll('#sigDetails .res-detail').forEach(x => { x.hidden = true; });
      body.querySelectorAll('tr[data-sig]').forEach(tr => tr.addEventListener('click', () => {
        const box = document.getElementById('sig-detail-' + tr.dataset.sig);
        if (!box) return;
        const opening = box.hidden;
        body.querySelectorAll('#sigDetails .res-detail').forEach(x => { x.hidden = true; });
        box.hidden = !opening;
        if (opening) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }));
    };
    document.getElementById('sigHorizon').addEventListener('change', draw);
    document.getElementById('sigSort').addEventListener('change', draw);
    draw();
  }

  /* ---------- 4. industry data ---------- */
  const metricLabels = {
    hog_price_4w_pct: '猪价 4 周变化', hog_price_13w_pct: '猪价 13 周变化', hog_price_52w_pct: '猪价 52 周变化',
    hog_price_1y_percentile: '猪价 1 年分位', hog_price_3y_percentile: '猪价 3 年分位',
    corn_4w_pct: '玉米 4 周变化', soymeal_4w_pct: '豆粕 4 周变化',
    grain_ratio_13w_pct: '猪粮比 13 周变化', grain_ratio_52w_pct: '猪粮比 52 周变化',
    grain_ratio_1y_percentile: '猪粮比 1 年分位', grain_ratio_3y_percentile: '猪粮比 3 年分位',
    grain_ratio_vs_breakeven_6: '猪粮比距 6:1 盈亏线', sow_herd_latest: '能繁母猪（万头）',
    sow_herd_yoy_pct: '能繁母猪同比', piglet_price_26w_pct: '仔猪价 26 周变化',
    sow_price_26w_pct: '母猪价 26 周变化', hog_future_13w_pct: '生猪期货 13 周变化',
    hog_future_vs_spot_pct: '期货较现货', warehouse_13w_pct: '仓单代理 13 周变化',
    rebar_spot_4w_pct: '螺纹现货 4 周变化', rebar_spot_13w_pct: '螺纹现货 13 周变化',
    rebar_spot_1y_percentile: '螺纹现货 1 年分位', rebar_spot_3y_percentile: '螺纹现货 3 年分位',
    spot_minus_future_latest: '现货-期货价差', spot_minus_future_1y_percentile: '期现价差 1 年分位',
    spot_minus_future_4w_change: '期现价差 4 周变化',     rebar_minus_ironore_coke_latest: '简化原料价差',
    rebar_minus_ironore_coke_1y_percentile: '简化价差 1 年分位',
    deal_weight_13w_pct: '出栏均重 13 周变化', white_carcass_13w_pct: '白条肉 13 周变化',
    grain_ratio_vs_hog_price_corr: '猪粮比与猪价相关性',
  };
  function renderIndustryData(d) {
    const host = document.getElementById('mount-industryData');
    const html = (d.industries || []).map(ind => {
      const indicators = ind.indicators || [];
      const table = `<div class="tablebox"><table class="res-table"><thead><tr><th>指标</th><th>最新值</th><th>单位</th><th>数据日期</th><th>滞后天数</th><th>频率</th><th>来源</th><th>样本</th></tr></thead><tbody>` +
        indicators.map(x => `<tr><td><b>${esc2(x.name)}</b><div class="res-footnote">${esc2(x.economic_meaning || '')}</div></td>` +
          `<td>${x.latest_value === null || x.latest_value === undefined ? '—' : num2(x.latest_value, 2)}</td><td>${esc2(x.unit)}</td>` +
          `<td>${esc2(x.latest_date || '—')}</td><td>${x.lag_days === null || x.lag_days === undefined ? '—' : x.lag_days}</td><td>${esc2(x.frequency)}</td>` +
          `<td>${x.source_url ? `<a href="${esc2(x.source_url)}" target="_blank" rel="noopener">${esc2(x.source_name)} ↗</a>` : esc2(x.source_name)}</td><td>${x.observations}</td></tr>`).join('') + '</tbody></table></div>';
      const charts = indicators.filter(x => (x.chart || []).length).map(x =>
        `<div class="res-chartcard"><span class="res-sub">${esc2(x.name)} · ${esc2(x.unit)}</span>${sparkline(x.chart)}</div>`).join('');
      const derived = Object.entries(ind.derived_metrics || {}).map(([k, v]) => kv(metricLabels[k] || k, num2(v, 3))).join('');
      const comps = ind.company_mapping || [];
      return `<div class="res-card"><div class="res-card-head"><div><b class="res-title">${esc2(ind.label)}</b>${pill('024 试点行业', 'res-pill-blue')}</div><span class="res-sub">${esc2(ind.as_of)}</span></div>` +
        `<div class="res-notice">${esc2(ind.note || '')}</div>${table}<div class="res-chartgrid">${charts}</div>` +
        `<div class="res-sub res-sep">024 计算结果（由已采集指标派生，不重新计算）</div><div class="res-kv-grid">${derived || '<span class="res-nodata">无派生指标</span>'}</div>` +
        `<div class="res-sub res-sep">024 解释与限制</div><ul class="res-ul">${(ind.interpretation || []).map(s => `<li>${esc2(s)}</li>`).join('')}</ul>` +
        `<div class="res-sub res-sep">024 公司映射（原始业务关联，非 026 主板验证结论）</div>` +
        `<div class="tablebox"><table class="res-table"><thead><tr><th>公司</th><th>业务关联</th><th>披露期</th><th>强度</th><th>预期角色</th><th>PE-TTM</th><th>26 周</th></tr></thead><tbody>` +
        comps.map(c => `<tr><td>${esc2(c.name)} <span class="code">${esc2(c.code)}</span></td><td>${esc2(c.business_link)}</td><td>${esc2(c.link_source_period)}</td><td>${esc2(c.link_strength)}</td><td>${esc2(c.expected_role)}</td><td>${num2(c.pe_ttm)}</td><td>${pct2(c.ret_26w_pct)}</td></tr>`).join('') + `</tbody></table></div>` +
        `<div class="res-links">${reportLink('report_024', '024 产业数据报告')}${reportLink('source_quality_024', '数据源质量评估')}</div></div>`;
    }).join('');
    const batches = (d.collection_batches || []).slice(0, 5).map(b => `<tr><td>${esc2(b.started_at)}</td><td>${esc2(b.batch_id)}</td><td>${b.rows_inserted}</td><td>${b.rows_updated}</td><td>${esc2(b.status)}</td></tr>`).join('');
    host.innerHTML = `<div class="res-notice notice">${esc2(d.scope_note || '')} 表中“数据日期”是指标所属周期，不是发布日期；缺少发布日期时不能用于严格时点回测。事实为已采集指标原值，解释与派生结果为推断，传导链条为未验证假设。</div>` + html +
      `<div class="res-sub res-sep">最近采集批次（增量更新验证）</div><div class="tablebox"><table class="res-table"><thead><tr><th>采集时间</th><th>批次</th><th>新增</th><th>修订</th><th>状态</th></tr></thead><tbody>${batches}</tbody></table></div>` +
      sourceLine('024 独立库 industry024.duckdb 与指标定义表');
  }

  /* ---------- 5. research progress ---------- */
  function renderProgress(d) {
    const host = document.getElementById('mount-researchProgress');
    const c = d.counts || {};
    const tasks = (d.tasks || []).map(t => `<div class="res-card"><div class="res-card-head"><div><b class="res-title">${esc2(t.task)}</b><div class="res-sub">${esc2(t.title)}</div></div>${pill(t.research_status, 'res-pill-green')}</div>` +
      `<div class="res-para">${esc2(t.summary || '')}</div><div class="res-kv-grid">${kv('报告生成时间', txt(t.generated_at))}${kv('状态类别', t.investment_status)}</div>` +
      `<div class="res-links">${taskReportId(t.report) ? reportLink(taskReportId(t.report), '打开报告') : '<span class="res-nodata">报告副本不可用</span>'}</div></div>`).join('');
    const verdicts = Object.entries(c.verdicts || {}).map(([k, v]) => kv(k, v)).join('');
    host.innerHTML = `<div class="res-notice notice">${esc2(d.distinction || '')}</div>` +
      `<div class="res-kpis">${kpi('已完成研究任务', (d.tasks || []).length, '023—026')}${kpi('行业排序数', c.industries_ranked, '025')}${kpi('已验证公司', c.companies_validated, '026')}` +
      `${kpi('主板候选', c.companies_mainboard, '非主板单列')}${kpi('026 原始可进 020', c.verified_ready_for_020, '026 结论，非当前流程状态')}</div>` +
      `<div class="res-notice notice">本页是 023—026 研究完成时的快照。030 之后 020 报告与 021 跟踪的实际状态请在「个股研究 → 025/026 研究流转」查看；两者不是同一时点的数据。</div>` +
      tasks + `<div class="res-grid2 res-sep"><div><span class="res-sub">026 结论分布</span><div class="res-kv-grid">${verdicts}</div></div>` +
      `<div><span class="res-sub">数据缺口</span><ul class="res-ul">${(d.data_gaps || []).map(s => `<li>${esc2(s)}</li>`).join('')}</ul></div></div>` +
      `<div class="res-sub res-sep">研究边界与转换时记录（非当前页面接入状态）</div><ul class="res-ul">${(d.not_integrated || []).map(s => `<li>${esc2(s)}</li>`).join('')}</ul>` +
      sourceLine('reports/DEV_TASK_023—026 报告文件时间戳与结构化结果');
  }

  /* ---------- live industry views (main database, no static snapshot) ---------- */
  const industryKindLabel = { price: '价格', inventory: '库存', hog: '生猪产业链', macro: '宏观供需' };
  const industryChange = (v) => (v === null || v === undefined || !Number.isFinite(Number(v))) ? '—' : (Number(v) > 0 ? '+' : '') + Number(v).toFixed(2) + '%';

  function renderLiveIndustries(d) {
    const host = document.getElementById('mount-industryRadar');
    if (!host) return;
    const rows = (d.industries || []).map(x => {
      const indicators = x.indicators || [];
      const changes = indicators.map(i => Number(i.change_pct)).filter(Number.isFinite);
      return {
        industry: x.industry,
        companies_mapped: x.companies_mapped || 0,
        indicators,
        count: indicators.length,
        up: changes.filter(v => v > 0).length,
        down: changes.filter(v => v < 0).length,
        as_of: indicators.map(i => i.as_of || '').sort().pop() || x.as_of || '—',
      };
    }).sort((a, b) => b.count - a.count || b.companies_mapped - a.companies_mapped || String(a.industry).localeCompare(String(b.industry), 'zh-CN'));
    const mapped = Array.isArray(d.coverage) ? d.coverage : [];
    const covered = new Set(rows.map(x => x.industry));
    const noLive = mapped.filter(x => !covered.has(x.industry));
    const indicatorTotal = rows.reduce((n, x) => n + x.count, 0);
    const companyTotal = mapped.reduce((n, x) => n + Number(x.companies || 0), 0);
    const head = `<div class="res-kpis">${kpi('实时覆盖行业', rows.length, '主库')}${kpi('实时指标', indicatorTotal, '最新观测')}${kpi('行业映射公司记录', companyTotal, '本地申万缓存')}${kpi('最新数据日', rows[0]?.as_of || '—', '指标最大日期')}</div>` +
      `<div class="res-notice notice">本表只使用本地主库实时接口，不再读取 025 静态排序快照。排序依据是实时指标数量与映射公司数，代表数据覆盖，不代表投资机会大小；价格/库存变化是行业代理事实，不等于具体公司利好或利空。</div>`;
    const tableRows = rows.map((x, i) => `<tr><td>#${i + 1}</td><td><b>${esc2(x.industry)}</b></td>` +
      `<td>${x.companies_mapped}</td><td>${x.count}</td>` +
      `<td><span class="up">${x.up} 涨</span> / <span class="down">${x.down} 跌</span></td>` +
      `<td>${esc2(x.as_of)}</td><td>${esc2(x.indicators.slice(0, 3).map(z => z.code).join('、') || '—')}</td></tr>`).join('');
    const table = `<div class="tablebox"><table class="res-table"><thead><tr><th>排序</th><th>申万一级行业</th><th>映射公司</th><th>实时指标</th><th>指标变化</th><th>最新数据日</th><th>代表指标</th></tr></thead><tbody>${tableRows}</tbody></table></div>`;
    const noLiveHtml = noLive.length ? `<details class="res-card" style="margin-top:12px"><summary>${noLive.length} 个行业有公司映射但没有免费高频实时指标，不参与排序</summary>` +
      `<div class="res-footnote" style="margin-top:8px">${esc2(noLive.map(x => x.industry + '（' + x.companies + ' 家）').join('、'))}</div></details>` : '';
    host.innerHTML = head + table + noLiveHtml +
      `<div class="res-source">来源：本地主库 /api/research/industry-dashboard · 数据边界：${esc2(d.boundary || '')}</div>`;
  }

  function renderLiveIndustryData(d) {
    const host = document.getElementById('mount-industryData');
    if (!host) return;
    const industries = d.industries || [];
    const total = industries.reduce((n, x) => n + (x.indicators || []).length, 0);
    const head = `<div class="res-kpis">${kpi('实时行业', industries.length, '主库')}${kpi('实时指标', total, '最新观测')}${kpi('映射公司记录', (d.coverage || []).reduce((n, x) => n + Number(x.companies || 0), 0), '本地映射')}</div>` +
      `<div class="res-notice notice">本区只显示本地主库实时采集，不再读取 024 静态产业快照。“较上期”为最新观测相对上一观测的变化百分比；宏观指标为月度同比值的变化。价格/库存是行业事实，不构成公司利好或利空结论。</div>`;
    const rows = industries.map(ind => (ind.indicators || []).map((x, i) =>
      `<tr>${i === 0 ? `<td rowspan="${(ind.indicators || []).length}"><b>${esc2(ind.industry)}</b><div class="res-footnote">映射 ${ind.companies_mapped ?? 0} 家公司</div></td>` : ''}` +
      `<td>${esc2(x.code)}</td><td>${esc2(industryKindLabel[x.kind] || x.kind)}</td><td>${num2(x.latest)}</td>` +
      `<td>${esc2(x.unit)}</td><td class="${Number(x.change_pct) > 0 ? 'up' : (Number(x.change_pct) < 0 ? 'down' : '')}">${industryChange(x.change_pct)}</td>` +
      `<td>${esc2(x.as_of)}</td><td>${esc2(x.source)}</td></tr>`).join('')).join('');
    host.innerHTML = head + `<div class="tablebox"><table class="res-table"><thead><tr>` +
      `<th>申万一级行业</th><th>指标</th><th>类型</th><th>最新值</th><th>单位</th><th>较上期</th><th>数据日</th><th>来源</th>` +
      `</tr></thead><tbody>${rows}</tbody></table></div>` +
      `<div class="res-source">来源：本地主库 /api/research/industry-dashboard · 数据边界：${esc2(d.boundary || '')}</div>`;
  }

  /* ---------- bootstrap ---------- */
  (async () => {
    try {
      const manifest = await get('manifest');
      const at = manifest.generated_at;
      if (at) convertedAt = new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
      }).format(new Date(at)) + ' 北京时间';
    } catch (_) { /* keep the explicit unknown label if manifest is unavailable */ }
    const tasks = [
      ['companyValidation', 'companies', renderCompanies],
      ['signalEvidence', 'signals', renderSignals],
      ['researchProgress', 'progress', renderProgress],
    ];
    const liveTask = (async () => {
      try {
        const live = await getLive();
        renderLiveIndustries(live);
        renderLiveIndustryData(live);
      } catch (e) {
        mountError('industryRadar', e);
        mountError('industryData', e);
      }
    })();
    await Promise.all(tasks.map(async ([id, name, fn]) => {
      try { fn(await get(name)); } catch (e) { mountError(id, e); }
    }));
    await liveTask;
  })();
})();
