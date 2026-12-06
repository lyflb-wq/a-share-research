/* Unified recommendation output: formal / watch / not recommended.
 * Reads only local backend APIs; no static snapshot and no model key in browser.
 */
(() => {
  'use strict';
  const API = window.ASHARE_API_BASE || '';
  const nav = document.querySelector('nav.workspace-nav');
  const panels = document.getElementById('workspacePanels');
  if (!nav || !panels || document.getElementById('panel-recommendation')) return;

  const section = document.createElement('section');
  section.className = 'workspace-panel';
  section.id = 'panel-recommendation';
  section.innerHTML = '<div class="panel-heading"><h2>个股推荐</h2>' +
    '<span class="panel-caption">研究结论最终输出层：正式推荐 / 重点观察 / 暂不推荐；含AI研判、推荐历史与跟踪关联</span></div>' +
    '<div id="mount-recommendation" class="res-mount"><div class="empty">正在读取本地推荐决策…</div></div>';
  panels.appendChild(section);
  const button = document.createElement('button');
  button.className = 'workspace-tab';
  button.type = 'button';
  button.textContent = '个股推荐';
  button.dataset.panel = 'recommendation';
  nav.appendChild(button);

  const esc = v => String(v ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const listText = v => Array.isArray(v) ? v.map(x => esc(typeof x === 'object' ? (x.text || x.detail || x.title || JSON.stringify(x)) : x)).join('；') || '—' : esc(v || '—');
  const mount = () => document.getElementById('mount-recommendation');
  const get = async path => {
    const r = await fetch(API + path + '?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  };

  function statusClass(s) {
    if (s === '正式推荐') return 'res-pill-green';
    if (s === '重点观察') return 'res-pill-amber';
    return 'res-pill-muted';
  }

  function renderList(data, ai) {
    const host = mount();
    if (!host) return;
    const c = data.counts || {};
    const aiOut = (ai.output || {});
    const head = '<div class="res-kpis">' +
      `<div class="res-kpi"><span>正式推荐</span><b>${c['正式推荐'] ?? 0}</b></div>` +
      `<div class="res-kpi"><span>重点观察</span><b>${c['重点观察'] ?? 0}</b></div>` +
      `<div class="res-kpi"><span>暂不推荐</span><b>${c['暂不推荐'] ?? 0}</b></div>` +
      `<div class="res-kpi"><span>AI成功研判</span><b>${(ai.counts || {}).success ?? 0}</b></div></div>` +
      `<div class="res-notice notice">AI引擎：${esc(ai.provider)} / ${esc(ai.model)}，仅本机调用；模型建议不覆盖研究门槛，正式推荐必须同时通过证据准入。当前如无正式推荐，不为了验收强行生成。</div>` +
      `<div class="res-sub">最新证据指纹：${esc(aiOut.evidence_fingerprint || '—')} · 决策规则：${esc(data.model_version || '—')}</div>`;

    const rows = (data.items || []).map(x => `<tr data-rec="${esc(x.code)}" class="res-row" style="cursor:pointer">` +
      `<td><b>${esc(x.stock_name || x.code)}</b><span class="code">${esc(x.code)}</span></td>` +
      `<td>${esc(x.industry)}</td><td>${esc(x.strategy)}</td>` +
      `<td><span class="res-pill ${statusClass(x.status)}">${esc(x.status)}</span></td>` +
      `<td>${esc(x.decision_date)}</td><td>${esc(x.evidence_completeness)}</td>` +
      `<td>${esc(x.payload?.ai_status || '—')} / ${esc(x.payload?.ai_confidence || '—')}</td>` +
      `<td>${esc(x.next_review_date)}</td></tr>`).join('');
    const table = `<div class="tablebox" style="margin-top:12px"><table class="res-table"><thead><tr>` +
      '<th>股票</th><th>行业</th><th>策略</th><th>推荐状态</th><th>决策日</th><th>证据完整度</th><th>AI建议 / 置信</th><th>下次复核</th>' +
      `</tr></thead><tbody>${rows || '<tr><td colspan="8">当前没有推荐决策记录</td></tr>'}</tbody></table></div>`;
    host.innerHTML = head + table + '<div id="recDetail" class="card" style="margin-top:12px"><div class="empty">点击股票查看完整投资逻辑、AI研判、推荐历史与跟踪记录。</div></div>';
    host.querySelectorAll('[data-rec]').forEach(tr => tr.addEventListener('click', () => loadDetail(tr.dataset.rec)));
  }

  function renderDetail(code, d) {
    const box = document.getElementById('recDetail');
    if (!box) return;
    const dec = d.decision || {};
    const ai = (d.ai || {}).output || {};
    const hist = (d.history || []).map(h => `<tr><td>${esc(h.changed_at)}</td><td>${esc(h.from_status)}</td>` +
      `<td>${esc(h.to_status)}</td><td>${esc(h.reason)}</td></tr>`).join('');
    const tracking = (d.tracking || []).map(t => `<tr><td>${esc(t.snapshot_date)}</td><td>${esc(t.strategy)}</td>` +
      `<td>${esc((t.payload || {}).as_of || '—')}</td></tr>`).join('');
    const signal = (dec.payload || {}).historical_signal || {};
    box.innerHTML = '<div class="top"><b>' + esc(dec.stock_name || code) + ' ' + esc(code) + '</b>' +
      `<span class="res-pill ${statusClass(dec.status)}">${esc(dec.status)}</span></div>` +
      `<div class="res-para" style="margin-top:8px"><b>核心投资逻辑：</b>${esc(dec.core_logic)}</div>` +
      `<div class="res-grid2"><div><span class="res-sub">关键支持证据</span><div class="res-para">${listText(dec.supporting_evidence)}</div>` +
      `<span class="res-sub">主要上涨驱动</span><div class="res-para">${listText(dec.catalysts)}</div>` +
      `<span class="res-sub">估值判断</span><div class="res-para">${esc(dec.valuation_view)}</div></div>` +
      `<div><span class="res-sub">关键反面证据</span><div class="res-para">${listText(dec.contrary_evidence)}</div>` +
      `<span class="res-sub">主要风险</span><div class="res-para">${listText(dec.risks)}</div>` +
      `<span class="res-sub">逻辑失效条件</span><div class="res-para">${listText(dec.invalidation_conditions)}</div></div></div>` +
      `<div class="res-notice notice" style="margin-top:10px"><b>AI综合研判：</b>${esc(ai.core_logic || '未完成')} · ` +
      `建议 ${esc(ai.status_suggestion || '—')} · 置信 ${esc(ai.confidence || '—')} · 模型 ${esc((d.ai || {}).model || '—')}</div>` +
      `<div class="res-sub res-sep">AI事实证据</div><div class="res-para">${listText(ai.fact_evidence)}</div>` +
      `<div class="res-sub res-sep">AI推断</div><div class="res-para">${listText(ai.inference)}</div>` +
      `<div class="res-sub res-sep">数据缺口</div><div class="res-para">${listText(ai.data_gaps)}</div>` +
      `<div class="res-sub res-sep">推荐历史版本</div><div class="tablebox"><table class="res-table"><thead><tr><th>时间</th><th>原状态</th><th>新状态</th><th>触发原因</th></tr></thead><tbody>${hist || '<tr><td colspan="4">暂无历史版本</td></tr>'}</tbody></table></div>` +
      `<div class="res-sub res-sep">机会跟踪关联</div><div class="tablebox"><table class="res-table"><thead><tr><th>快照日</th><th>策略</th><th>数据日</th></tr></thead><tbody>${tracking || '<tr><td colspan="3">暂无跟踪快照</td></tr>'}</tbody></table></div>` +
      `<div class="res-sub res-sep">历史实证关联</div><div class="res-para">${signal.signal_id ? esc(signal.signal_id + ' · ' + signal.direction + ' · ' + signal.status) : '该决策尚未进入历史实证'}</div>`;
  }

  async function loadDetail(code) {
    const box = document.getElementById('recDetail');
    if (box) box.innerHTML = '<div class="empty">正在读取推荐详情…</div>';
    try { renderDetail(code, await get('/api/recommendation/detail/' + encodeURIComponent(code))); }
    catch (e) { if (box) box.innerHTML = '<div class="res-error">详情读取失败：' + esc(e.message) + '</div>'; }
  }

  async function boot() {
    const host = mount();
    if (!host) return;
    try {
      const [list, ai] = await Promise.all([get('/api/recommendation/list'), get('/api/ai/status')]);
      renderList(list, ai);
    } catch (e) {
      host.innerHTML = '<div class="res-error">推荐数据读取失败：' + esc(e.message) + '</div>';
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
