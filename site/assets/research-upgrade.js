/* Dashboard1 investment-research upgrade view.
 * Mounts into the existing 信号中心 panel without changing navigation.
 * All numbers come from live backend APIs; no static demo values.
 */
(function () {
  'use strict';
  const API = window.ASHARE_API_BASE || '';
  const esc = v => String(v == null ? '—' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = v => v == null ? '—' : (typeof v === 'number' ? (v > 1 ? v.toFixed(2) : (v * 100).toFixed(1) + '%') : esc(v));
  const get = async url => { const r = await fetch(url, {cache: 'no-store'}); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };

  function mountPoint() {
    let p = document.getElementById('panel-signals');
    if (!p) p = document.getElementById('panel-signalEvidence');
    if (!p) p = document.querySelector('.wrap');
    return p;
  }

  function render(box, universe, perf) {
    const c = universe.counts || {};
    const byBoard = universe.opportunity_by_board || [];
    const boardText = byBoard.map(b => `${esc(b.board)} ${b.rows} 条/${b.distinct_stocks} 只`).join(' · ') || '—';
    const strategies = perf.strategies || {};
    const stratRows = Object.entries(strategies).map(([k, s]) => {
      const h = s.horizons || {};
      const w = h['20'] && h['20'].returns ? h['20'].returns.win_rate : null;
      const samples = h['20'] && h['20'].returns ? h['20'].returns.samples : 0;
      const w3 = h['15'] ? h['15'].status : 'n/a';
      const stage = w3 === 'accumulating' ? '样本积累中' : esc(w3);
      return `<tr><td>${esc(k)}</td><td>${s.signals}</td><td>${s.filled}</td><td>${samples ? fmt(w) : '—'}</td><td>${samples || 0}</td><td>${stage}</td></tr>`;
    }).join('');
    const audit = perf.audit_samples || {};
    const audit5 = audit.horizons && audit.horizons['5'];
    const auditText = audit5 && audit5.returns ? `${audit5.returns.samples} 个样本 · 胜率 ${fmt(audit5.returns.win_rate)} · 平均 ${fmt(audit5.returns.mean_return)}` : '暂无到期样本';

    box.innerHTML = `
      <div class="card" style="margin-top:14px">
        <div class="top"><b>投资研究体系升级（真实数据 · 口径显式）</b><span class="pill" id="ruStatus">已读取</span></div>
        <p class="panel-caption" style="margin:8px 0">正式机会发现/新研究对象仅主板；历史非主板数据保留。以下计数严格区分，不做综合评分。</p>
        <div class="grid">
          <div class="card"><div class="k">股票池（含历史）</div><div class="v">${c.stock_universe || 0}</div><div class="k">sync_state 全量</div></div>
          <div class="card"><div class="k">机会记录行</div><div class="v">${c.opportunity_rows || 0}</div><div class="k">${c.distinct_opportunity_stocks || 0} 只独立股票</div></div>
          <div class="card"><div class="k">多策略重叠</div><div class="v">${c.multi_strategy_stocks || 0}</div><div class="k">保留独立策略逻辑</div></div>
          <div class="card"><div class="k">深度研究 / 跟踪</div><div class="v small">${c.deep_reports || 0} / ${c.tracking_snapshots || 0}</div><div class="k">六类驱动 ${c.driver_observations || 0} 观测 / ${c.distinct_driver_stocks || 0} 只</div></div>
        </div>
        <div class="k" style="margin-top:8px">机会板块口径：${boardText}</div>
        <div class="top" style="margin-top:14px"><b>四大策略表现（前瞻跟踪，非历史回测）</b></div>
        <div class="k" style="margin:6px 0">${esc(perf.validation_nature || '')} · 3/6/12 周需 15/30/60 交易日；当前信号尚未到期，标注为"样本积累中"，不生成虚构收益。被排除样本 ${perf.excluded_sample_count || 0} 条单列，不混入胜率。</div>
        <div class="tablebox" style="margin-top:8px"><table><thead><tr><th>策略</th><th>信号</th><th>可成交</th><th>20日胜率</th><th>20日样本</th><th>3周</th></tr></thead><tbody>${stratRows || '<tr><td colspan="6" class="empty">暂无信号</td></tr>'}</tbody></table></div>
        <div class="k" style="margin-top:8px">可验证历史样本（独立于四策略）：${esc(auditText)}</div>
        <div class="k" style="margin-top:6px;color:#fca5a5">数据限制：退市覆盖不足存在幸存者偏差；未存储逐信号市场环境/阶段快照，分层统计暂不可用；交易成本按双边佣金+滑点+印花税计。</div>
        <div class="toolbar" style="margin-top:10px">
          <input id="ruCode" placeholder="主板代码，如 sh.600600" value="sh.600600">
          <button id="ruProfile">查看六类驱动档案</button>
          <span class="k" id="ruHint">事实 / 推断 / 风险 / 数据缺口分开显示</span>
        </div>
        <div id="ruProfileBox" class="card" style="margin-top:10px"><div class="empty">输入主板代码查看六类驱动档案</div></div>
      </div>`;

    document.getElementById('ruProfile').addEventListener('click', async () => {
      const code = document.getElementById('ruCode').value.trim();
      const box = document.getElementById('ruProfileBox');
      box.innerHTML = '<div class="empty">读取中…</div>';
      try {
        const d = await get(API + '/api/research/driver-profile/' + encodeURIComponent(code));
        const rows = Object.entries(d.driver_types || {}).map(([k, v]) => {
          const facts = (v.facts || []).map(f => `<li>${esc(f.text)}${f.published_at ? ` <span class="k">（披露 ${esc(f.published_at)}）</span>` : ''}</li>`).join('');
          const judges = (v.judgements || []).map(x => `<li>${esc(x.text)}</li>`).join('');
          const risks = (v.risks || []).map(x => `<li>${esc(x.text)}</li>`).join('');
          const gaps = (v.gaps || []).map(x => `<li>${esc(x.text)}</li>`).join('');
          return `<details style="margin:6px 0"><summary><b>${esc(v.label)}</b> · ${esc(v.status)} · 事实 ${(v.facts||[]).length} / 推断 ${(v.judgements||[]).length} / 风险 ${(v.risks||[]).length} / 缺口 ${(v.gaps||[]).length}</summary>
            <div class="k" style="margin-top:6px">事实</div><ul>${facts || '<li class="k">无</li>'}</ul>
            <div class="k">分析判断（INFERENCE）</div><ul>${judges || '<li class="k">无</li>'}</ul>
            <div class="k">反面证据 / 风险</div><ul>${risks || '<li class="k">无</li>'}</ul>
            <div class="k">数据缺口（UNKNOWN，不填零）</div><ul>${gaps || '<li class="k">无</li>'}</ul></details>`;
        }).join('');
        box.innerHTML = `<div class="top"><b>${esc(code)} 六类驱动档案</b><span class="pill">${esc(d.board)} · 截止 ${esc(d.as_of)}</span></div>
          <div class="k" style="margin:6px 0">覆盖 ${d.coverage.factors_with_facts}/${d.coverage.total_factors} 类有事实；${esc(d.data_boundaries.availability_rule)}</div>
          ${rows}<div class="k" style="margin-top:8px;color:#fca5a5">阶段与驱动为可追溯描述/判断，不构成收益预测；不可用于精确时点回测。</div>`;
      } catch (e) {
        box.innerHTML = '<div class="empty">档案读取失败：' + esc(e.message) + '</div>';
      }
    });
  }

  async function init() {
    const p = mountPoint();
    if (!p || document.getElementById('researchUpgradeMount')) return;
    const box = document.createElement('div');
    box.id = 'researchUpgradeMount';
    p.appendChild(box);
    try {
      const [universe, perf] = await Promise.all([
        get(API + '/api/research/universe'),
        get(API + '/api/research/performance'),
      ]);
      render(box, universe, perf);
    } catch (e) {
      box.innerHTML = '<div class="card" style="margin-top:14px"><div class="empty">投资研究升级数据暂不可用：' + esc(e.message) + '</div></div>';
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  window.__researchUpgradeInit = init;
})();
