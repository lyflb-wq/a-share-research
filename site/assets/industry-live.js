/* Free public industry prosperity collected into the main warehouse.
 * Appends live data to the existing "产业数据与景气指标" panel; never replaces
 * the historical 024 snapshot. All numbers come from the local backend API.
 */
(() => {
  'use strict';
  const API_BASE = window.ASHARE_API_BASE || '';
  const esc = s => String(s ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(Number(v))) ? '—' : Number(v).toFixed(d);
  const pct = (v) => (v === null || v === undefined || !Number.isFinite(Number(v))) ? '—' : (Number(v) > 0 ? '+' : '') + Number(v).toFixed(2) + '%';
  const kindLabel = { price: '价格', inventory: '库存', hog: '生猪产业链', macro: '宏观供需' };
  const mount = () => {
    const source = document.getElementById('mount-industryData');
    if (!source || !source.parentNode) return null;
    // research-027.js replaces mount-industryData.innerHTML after its static
    // 024 snapshot loads. Keep the live block in a sibling mount so the static
    // renderer cannot wipe it, regardless of which fetch finishes first.
    let host = document.getElementById('mount-industryData-live');
    if (!host) {
      host = document.createElement('div');
      host.id = 'mount-industryData-live';
      host.className = 'res-mount';
      source.parentNode.insertBefore(host, source.nextSibling);
    }
    return host;
  };
  let attempts = 0;

  function renderLive(d) {
    const host = mount();
    if (!host) return;
    host.innerHTML = '';
    const industries = d.industries || [];
    const total = industries.reduce((n, x) => n + (x.indicators || []).length, 0);
    const head = `<div class="res-card" style="margin-bottom:14px"><div class="res-card-head"><div>` +
      `<b class="res-title">免费公开景气指标（主库实时采集）</b>` +
      `<span class="res-pill res-pill-green">自动更新 · 定时 + 手动</span></div>` +
      `<span class="res-sub">覆盖 ${industries.length} 个申万一级行业 · ${total} 个指标</span></div>` +
      `<div class="res-notice notice">${esc(d.boundary || '')} 本区数据由本地后端自动采集，` +
      `与上方 024 历史试点分开显示；“较上期”是指标值相对上一观测的变化百分比（宏观指标为月度同比值的变化），` +
      `价格/库存变化是行业事实，不等于某公司利好或利空。</div>` +
      `<div class="res-kpis"><span class="res-kpi"><b>${industries.length}</b><small>覆盖行业</small></span>` +
      `<span class="res-kpi"><b>${total}</b><small>景气指标</small></span>` +
      `<span class="res-kpi"><b>${(d.coverage || []).reduce((n, x) => n + Number(x.companies || 0), 0)}</b><small>已映射公司记录</small></span></div>` +
      `<div class="tablebox"><table class="res-table"><thead><tr>` +
      `<th>申万一级行业</th><th>指标</th><th>类型</th><th>最新值</th><th>单位</th><th>较上期</th><th>数据日</th><th>来源</th>` +
      `</tr></thead><tbody>`;
    const rows = industries.map(ind => (ind.indicators || []).map((x, i) =>
      `<tr>${i === 0 ? `<td rowspan="${(ind.indicators || []).length}"><b>${esc(ind.industry)}</b><div class="res-footnote">映射 ${ind.companies_mapped ?? 0} 家公司</div></td>` : ''}` +
      `<td>${esc(x.code)}</td><td>${esc(kindLabel[x.kind] || x.kind)}</td><td>${num(x.latest)}</td>` +
      `<td>${esc(x.unit)}</td><td class="${Number(x.change_pct) > 0 ? 'up' : (Number(x.change_pct) < 0 ? 'down' : '')}">${pct(x.change_pct)}</td>` +
      `<td>${esc(x.as_of)}</td><td>${esc(x.source)}</td></tr>`).join('')).join('');
    host.insertAdjacentHTML('beforeend', head + rows + '</tbody></table></div></div>');
  }

  function renderError(message) {
    const host = mount();
    if (!host) return;
    host.innerHTML = '';
    host.insertAdjacentHTML('beforeend', `<div class="res-card"><b>免费景气指标暂不可用</b>` +
      `<div class="res-footnote">${esc(message)}</div></div>`);
  }

  async function boot() {
    if (!mount()) {
      if (attempts++ < 20) setTimeout(boot, 300);
      return;
    }
    try {
      const response = await fetch(API_BASE + '/api/research/industry-dashboard', { cache: 'no-store' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      renderLive(await response.json());
    } catch (e) {
      renderError(e.message);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
