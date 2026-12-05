/* DEV_TASK_030 — display-only view of the 025/026 → 020 → 021 flow.
 * Reads the read-only /api/research-flow/* endpoints. No research result is
 * recomputed or reinterpreted here.
 */
(() => {
  'use strict';
  const mount = document.getElementById('mount-researchFlow');
  if (!mount || window.__dev030FlowMounted) return;
  window.__dev030FlowMounted = true;

  const API_BASE = window.ASHARE_API_BASE || '';
  const esc = s => String(s ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(Number(v))) ? '—' : Number(v).toFixed(d);
  const pct = v => (v === null || v === undefined || !Number.isFinite(Number(v))) ? '—' : (Number(v) * 100).toFixed(1) + '%';
  const admissionCls = a => a === 'eligible_020' ? 'rf-ok' : a === 'excluded' ? 'rf-bad' : 'rf-wait';
  let items = [];

  const kpi = (label, value, hint) => `<div class="rf-kpi"><span>${esc(label)}</span><b>${esc(value)}</b><i>${esc(hint)}</i></div>`;

  async function get(url) {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  function renderList() {
    const q = (document.getElementById('rfQuery')?.value || '').trim().toLowerCase();
    const adm = document.getElementById('rfAdmission')?.value || '';
    const rows = items.filter(x => {
      const hit = !q || (x.stock_name + x.code + x.industry).toLowerCase().includes(q);
      return hit && (!adm || x.admission === adm);
    });
    const tb = document.getElementById('rfBody');
    if (!tb) return;
    tb.innerHTML = rows.length ? rows.map(x => `<tr data-sid="${esc(x.subject_id)}" class="rf-row">` +
      `<td><b>${esc(x.stock_name)}</b><div class="rf-sub">${esc(x.code)} · ${esc(x.industry)}</div></td>` +
      `<td>${esc(x.source_type_label)}<div class="rf-sub">${esc(x.source_id)}</div></td>` +
      `<td><span class="rf-pill ${admissionCls(x.admission)}">${esc(x.admission_label)}</span><div class="rf-sub">${esc(x.final_verdict)}</div></td>` +
      `<td>${esc(x.status_label)}<div class="rf-sub">证据 ${esc(x.evidence_grade || '—')}</div></td>` +
      `<td>${x.report ? esc(x.report.conclusion_label) : '<span class="rf-sub">未生成</span>'}` +
        `${x.report ? `<div class="rf-sub">${esc(x.report.report_id)}</div>` : ''}</td>` +
      `<td>${x.snapshot ? esc(x.snapshot.snapshot_date) : '<span class="rf-sub">未登记</span>'}` +
        `${x.snapshot ? `<div class="rf-sub">${esc(x.snapshot.snapshot_id)}</div>` : ''}</td></tr>`).join('') :
      '<tr><td colspan="6" class="empty">没有符合筛选条件的研究对象。</td></tr>';
    const cnt = document.getElementById('rfCount');
    if (cnt) cnt.textContent = `显示 ${rows.length} / ${items.length} 家（点击行查看来源、证据与状态变化）`;
    tb.querySelectorAll('tr[data-sid]').forEach(tr => tr.addEventListener('click', () => detail(tr.dataset.sid)));
  }

  async function detail(sid) {
    const host = document.getElementById('rfDetail');
    if (!host) return;
    host.innerHTML = '<div class="empty">正在读取研究对象详情…</div>';
    try {
      const d = await get(API_BASE + '/api/research-flow/subject/' + encodeURIComponent(sid));
      const s = d.subject, r = d.deep_report, t = d.tracking || {};
      const err = s.evidence_ref || {};
      const val = err.valuation_price_state || {};
      const factValue = x => (String(x.item).includes('同比') || String(x.item).includes('环比')) ? pct(x.value) : num(x.value);
      const facts = (err.key_facts || []).map(x => `<li>${esc(x.item)}：${esc(factValue(x))} <span class="rf-sub">${esc(x.source)}</span></li>`).join('') || '<li>未提供结构化事实</li>';
      const supporting = (err.supporting_evidence || []).map(x => `<li>${esc(x.item)}：${esc(x.text)}</li>`).join('') || '<li>无</li>';
      const counter = (err.counter_evidence || []).map(x => `<li>${esc(x.text)}</li>`).join('') || '<li>无独立反面证据记录</li>';
      const risks = (err.risks || []).map(x => `<li>${esc(x.text)}</li>`).join('') || '<li>无</li>';
      const hist = (s.status_history || []).map(h => `<tr><td>${esc(h.changed_at)}</td><td>${esc(h.from_label)} → ${esc(h.to_label)}</td><td>${esc(h.reason)}</td><td>${esc(h.source)}</td></tr>`).join('') || '<tr><td colspan="4">无状态变化记录</td></tr>';
      const snap = (t.snapshots || [])[0] || null;
      host.innerHTML = `<div class="rf-card-head"><div><b class="rf-title">${esc(s.stock_name)}（${esc(s.code)}）</b>` +
        `<div class="rf-sub">${esc(s.source_type_label)} · ${esc(s.source_id)} · 关联行业 ${esc(s.industry)}</div></div>` +
        `<span class="rf-pill ${admissionCls(s.admission)}">${esc(s.admission_label)}</span></div>` +
        `<div class="rf-grid"><div><div class="rf-h">事实（026 原始证据）</div><ul class="rf-ul">${facts}</ul>` +
        `<div class="rf-h rf-sep">支持性证据</div><ul class="rf-ul">${supporting}</ul></div>` +
        `<div><div class="rf-h">推断与反面证据</div><ul class="rf-ul"><li><b>026 结论：</b>${esc(err.final_verdict)}</li><li><b>反面证据：</b>${esc(err.main_risk)}</li>${counter}${risks}</ul>` +
        `<div class="rf-h rf-sep">估值与价格位置</div><div class="rf-kv">PE-TTM ${esc(num(val.pe_ttm))} · 3 年分位 ${esc(pct(val.pe_percentile_250d))} · 26 周 ${esc(pct(val.r26w_pct))}</div></div></div>` +
        `<div class="rf-h rf-sep">020 正式深度研究</div>` +
        (r ? `<div class="rf-kv">报告 ${esc(r.report_id)} · 结论 <b>${esc(r.conclusion_label)}</b> · 研究日 ${esc(r.research_date)}</div>` +
          `<div class="rf-links"><a href="/api/deep-validation/report/${encodeURIComponent(r.report_id)}" target="_blank" rel="noopener">查看 020 报告 JSON ↗</a>` +
          `<a href="./data/research/reports/report_026.md" target="_blank" rel="noopener">026 原始报告 ↗</a></div>` :
          '<div class="rf-note">未生成正式报告：该对象不满足 020 准入条件，未补造结论。</div>') +
        `<div class="rf-h rf-sep">021 机会跟踪</div>` +
        (snap ? `<div class="rf-kv">快照 ${esc(snap.snapshot_id)} · 日期 ${esc(snap.snapshot_date)} · 当前状态 <b>${esc(s.status_label)}</b></div>` +
          `<div class="rf-links"><a href="/api/tracking/detail/${encodeURIComponent(sid)}" target="_blank" rel="noopener">查看 021 跟踪详情 ↗</a></div>` :
          '<div class="rf-note">未登记正式跟踪记录：未达到准入条件或 020 结论未支持。</div>') +
        `<div class="rf-h rf-sep">状态变化记录（可追溯）</div><div class="tablebox"><table class="rf-table"><thead><tr><th>时间</th><th>变化</th><th>原因</th><th>来源</th></tr></thead><tbody>${hist}</tbody></table></div>` +
        `<div class="rf-source">数据来源：/api/research-flow/subject/${esc(sid)} · 事实来自 025/026 原始证据，结论来自 020/021 正式记录；展示层未重算研究结果。缺失值保留为空，不显示为 0。</div>`;
    } catch (e) {
      host.innerHTML = '<div class="rf-note">研究对象详情读取失败：' + esc(e.message) + '</div>';
    }
  }

  mount.innerHTML = `<div class="rf-notice notice">数据性质：研究对象身份来自 025/026 已完成研究，020 报告与 021 跟踪由正式流程生成。准入结论沿用 026 原始判断；状态“继续观察”不等于确认投资机会。600188 兖矿能源的煤价预期差仍待验证。</div>` +
    `<div class="rf-toolbar"><input id="rfQuery" placeholder="搜索公司 / 代码 / 行业"><select id="rfAdmission">` +
    `<option value="">全部准入状态</option><option value="eligible_020">证据满足 020 准入</option>` +
    `<option value="pending">待验证</option><option value="not_admitted">不符合准入</option>` +
    `<option value="excluded">已排除</option></select><span id="rfCount" class="rf-sub">正在读取…</span></div>` +
    `<div class="tablebox"><table class="rf-table"><thead><tr><th>公司 / 行业</th><th>来源</th><th>026 准入结论</th><th>当前研究状态</th><th>020 报告</th><th>021 跟踪</th></tr></thead><tbody id="rfBody"><tr><td colspan="6" class="empty">正在读取研究流转数据…</td></tr></tbody></table></div>` +
    `<div id="rfDetail" class="rf-detail"><div class="empty">点击表格中的公司，查看来源证据、020/021 结果与状态变化。</div></div>`;

  document.getElementById('rfQuery').addEventListener('input', renderList);
  document.getElementById('rfAdmission').addEventListener('change', renderList);

  (async () => {
    try {
      const d = await get(API_BASE + '/api/research-flow/subjects');
      items = d.items || [];
      const eligible = items.filter(x => x.admission === 'eligible_020').length;
      const reported = items.filter(x => x.report).length;
      const tracked = items.filter(x => x.snapshot).length;
      const kpis = document.createElement('div');
      kpis.className = 'rf-kpis';
      kpis.innerHTML = kpi('研究对象', items.length, '025/026 来源') + kpi('020 准入', eligible, '仅 A 级证据') +
        kpi('已生成 020 报告', reported, '正式流程') + kpi('已登记 021 跟踪', tracked, '状态可追溯');
      mount.insertBefore(kpis, mount.firstChild);
      renderList();
    } catch (e) {
      document.getElementById('rfBody').innerHTML = '<tr><td colspan="6" class="empty">研究流转数据不可用：' + esc(e.message) + '</td></tr>';
    }
  })();
})();
