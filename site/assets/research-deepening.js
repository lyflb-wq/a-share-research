/* Dashboard1 research deepening view: real analytics + newly collected evidence.
 * Mounted into the existing signal panel; no parallel dashboard.
 */
(function () {
  'use strict';
  const API = window.ASHARE_API_BASE || '';
  const esc = v => String(v == null ? '—' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pct = v => v == null ? '—' : (typeof v === 'number' ? (v * 100).toFixed(1) + '%' : esc(v));
  const num = v => v == null ? '—' : (typeof v === 'number' ? v.toFixed(4) : esc(v));
  const get = async url => { const r = await fetch(url, {cache:'no-store'}); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  const bullets = (items, cls) => (items || []).slice(0, 6).map(x =>
    `<li class="${cls || ''}">${esc(x.text || x)}${x.reason ? ` <span class="k">（${esc(x.reason)}）</span>` : ''}</li>`).join('') || '<li class="k">无</li>';

  function mountPoint() {
    return document.getElementById('researchUpgradeMount') || document.getElementById('panel-signals') || document.querySelector('.wrap');
  }

  function renderCards(box, data) {
    const d = data || {};
    const breadth = d.breadth || {};
    const rates = (d.rates || []).map(r => `${esc(r.name)} ${num(r.value)}${esc(r.unit || '')}`).join(' · ') || '—';
    const industries = (d.industries_with_company_map || []).map(x => `${esc(x.industry)} ${x.mapped_stocks}`).join(' · ') || '—';
    const ds = d.data_status || {};
    const runs = (ds.latest_runs || []).map(r => `<tr><td>${esc(r.source)}</td><td>${esc(r.status)}</td><td>${r.rows_inserted || 0}</td><td>${esc(r.finished_at || '—')}</td></tr>`).join('');
    const hist = d.history || {};
    const histRows = Object.entries(hist.strategies || {}).map(([k, v]) =>
      `<tr><td>${esc(k)}</td><td>${v.records}</td><td>${v.distinct_stocks}</td><td>${v.repeated_records}</td><td>${v.multi_strategy_stocks}</td><td>${esc(v.forward_returns && v.forward_returns.status)}</td></tr>`).join('');
    box.innerHTML = `
      <div class="card" style="margin-top:14px" id="researchDeepenMount">
        <div class="top"><b>研究数据深化（真实数据 · 规则分析）</b><span class="pill" id="rdStatus">读取中</span></div>
        <p class="panel-caption" style="margin:8px 0">现有财务、行情、估值与历史机会记录已参与分析；新增公告、资金、宏观与行业证据按来源分层存储，规则结论不冒充模型结论。</p>
        <div class="grid">
          <div class="card"><div class="k">市场上涨占比</div><div class="v">${pct(breadth.up_ratio)}</div><div class="k">${breadth.stocks || 0} 只 · ${esc(d.as_of || '')}</div></div>
          <div class="card"><div class="k">全市场平均PE / PB</div><div class="v small">${num(d.valuation && d.valuation.mean_pe_ttm)} / ${num(d.valuation && d.valuation.mean_pb_mrq)}</div><div class="k">正值样本均值，非中位数</div></div>
          <div class="card"><div class="k">利率环境</div><div class="v small">${rates}</div><div class="k">公开利率 / 国债收益率</div></div>
          <div class="card"><div class="k">行业映射覆盖</div><div class="v small">${industries}</div><div class="k">公司—行业关联，非新闻数量</div></div>
        </div>
        <div class="k" style="margin-top:8px">${(d.channels || []).map(x => esc('· ' + x)).join('<br>')}</div>
        <div class="top" style="margin-top:14px"><b>历史机会利用（全部记录，不只看入选）</b></div>
        <div class="k" style="margin:6px 0">${esc(hist.scope || '')} · 共 ${hist.record_count || 0} 条 / ${hist.distinct_stocks || 0} 只 · 重复出现 ${hist.repeated_stock_count || 0} 只 · 被排除或低优先级 ${hist.excluded_count || 0} 条</div>
        <div class="tablebox"><table><thead><tr><th>策略</th><th>记录</th><th>独立股票</th><th>重复出现</th><th>多策略重叠</th><th>前瞻窗口</th></tr></thead><tbody>${histRows || '<tr><td colspan="6" class="empty">暂无机会记录</td></tr>'}</tbody></table></div>
        <div class="k" style="margin-top:6px;color:#fca5a5">机会记录生成于 12-03/04，3/6/12 周窗口未到期；不以短窗口收益评价策略有效性。</div>
        <div class="top" style="margin-top:14px"><b>新增数据采集运行</b></div>
        <div class="tablebox"><table><thead><tr><th>来源</th><th>状态</th><th>新增行</th><th>完成时间</th></tr></thead><tbody>${runs || '<tr><td colspan="4" class="empty">尚未采集</td></tr>'}</tbody></table></div>
        <div class="toolbar" style="margin-top:10px">
          <input id="rdCode" placeholder="输入真实股票代码" value="${esc(hist.repeated_examples && hist.repeated_examples[0] ? hist.repeated_examples[0].code : 'sh.600010')}">
          <select id="rdStrategy"><option value="value">价值</option><option value="growth">成长</option><option value="turnaround">困境反转</option><option value="institutional_flow">机构资金</option></select>
          <button id="rdAnalyze">查看证据与策略判断</button>
          <span class="k" id="rdHint">事实 / 推断 / 反面证据 / 缺口分开</span>
        </div>
        <div id="rdResult" class="card" style="margin-top:10px"><div class="empty">输入代码查看真实分析</div></div>
      </div>`;
    document.getElementById('rdStatus').textContent = '已读取';
    document.getElementById('rdAnalyze').addEventListener('click', async () => {
      const code = document.getElementById('rdCode').value.trim();
      const strategy = document.getElementById('rdStrategy').value;
      const target = document.getElementById('rdResult');
      target.innerHTML = '<div class="empty">读取中…</div>';
      try {
        const d = await get(API + '/api/research/intelligence/' + encodeURIComponent(code) + '?strategy=' + encodeURIComponent(strategy));
        const fin = d.financial_trend || {};
        const mkt = d.market_valuation || {};
        const ind = Object.entries(fin.indicators || {}).slice(0, 6).map(([k, v]) =>
          `<li>${esc(v.label)}：${(v.series || []).slice(-4).map(p => `${esc(p.period)} ${esc(p.value)}`).join(' → ')} <span class="k">披露 ${esc(v.published_at)}</span></li>`).join('');
        const returns = Object.entries(mkt.returns || {}).map(([k, v]) =>
          `<tr><td>${esc(k)}日</td><td>${pct(v.stock_return)}</td><td>${pct(v.market_return_equal_weight)}</td><td>${pct(v.excess_vs_market)}</td><td>${esc(v.status)}</td></tr>`).join('');
        const pctRows = Object.entries(mkt.valuation_percentiles || {}).map(([k, v]) =>
          `<li>${esc(v.label)} ${num(v.current)} · 历史分位 ${pct(v.percentile)}（${v.samples} 样本）</li>`).join('');
        const se = d.strategy_evidence || {};
        target.innerHTML = `
          <div class="top"><b>${esc(code)} · ${esc(strategy)} 策略证据</b><span class="pill">截止 ${esc(se.as_of || fin.as_of || '—')}</span></div>
          <div class="k" style="margin:6px 0">规则输入：收入同比 ${num(se.inputs && se.inputs.financial_latest && se.inputs.financial_latest.FIN_REVENUE_Q_YOY)} · 净利同比 ${num(se.inputs && se.inputs.financial_latest && se.inputs.financial_latest.FIN_PARENT_NP_Q_YOY)} · 经营现金流/净利 ${num(se.inputs && se.inputs.financial_latest && se.inputs.financial_latest.FIN_CFO_TO_NP_CUM)} · PE分位 ${pct(se.inputs && se.inputs.pe_percentile)} · PB分位 ${pct(se.inputs && se.inputs.pb_percentile)}</div>
          <div class="k">多期财务趋势（来自已披露数据，未填零）</div><ul>${ind || '<li class="k">无可用指标</li>'}</ul>
          <div class="tablebox"><table><thead><tr><th>窗口</th><th>本股</th><th>等权市场</th><th>相对强弱</th><th>状态</th></tr></thead><tbody>${returns || '<tr><td colspan="5" class="empty">无行情</td></tr>'}</tbody></table></div>
          <div class="k" style="margin-top:8px">估值历史分位</div><ul>${pctRows || '<li class="k">无有效正值序列</li>'}</ul>
          <div class="k">行业与成交</div><div class="k">${esc(JSON.stringify(mkt.industry || {}))}</div><div class="k">成交额5/20日比 ${num(mkt.amount_ratio_5_20)}（行为代理，不是机构持仓）</div>
          <div class="k" style="margin-top:8px">策略事实</div><ul>${bullets(se.facts, '')}</ul>
          <div class="k">分析判断（规则推断）</div><ul>${bullets(se.judgements)}</ul>
          <div class="k">反面证据 / 风险</div><ul>${bullets(se.risks)}</ul>
          <div class="k">数据缺口（不填零）</div><ul>${bullets(se.gaps)}</ul>
          <div class="k" style="margin-top:8px;color:#fca5a5">${esc(se.data_boundaries && se.data_boundaries.rule_based ? '规则分析，非大模型结论；不输出收益预测' : '')}</div>`;
      } catch (e) {
        target.innerHTML = '<div class="empty">分析失败：' + esc(e.message) + '</div>';
      }
    });
  }

  async function init() {
    if (document.getElementById('researchDeepenMount')) return;
    const p = mountPoint();
    if (!p) return;
    const box = document.createElement('div');
    p.appendChild(box);
    try {
      const [impact, status, history] = await Promise.all([
        get(API + '/api/research/market-impact'),
        get(API + '/api/research/data-status'),
        get(API + '/api/research/history-effectiveness'),
      ]);
      renderCards(box, {market_impact: impact, data_status: status, history});
    } catch (e) {
      box.innerHTML = '<div class="card" style="margin-top:14px"><div class="empty">研究深化数据暂不可用：' + esc(e.message) + '</div></div>';
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 200));
  else setTimeout(init, 200);
  window.__researchDeepenInit = init;
})();
