/* Dashboard1 v55 — 核心研究业务链路贯通。
 * 展示层只聚合已有真实业务记录，不改任何数据口径、计算、准入门槛或决策规则。
 * 四个模块围绕同一条业务链：产业主题 → 候选公司 → 公司研究 → AI研判 → 决策 → 跟踪。
 * 技术编号、模型审计与原始字段仅出现在可折叠的“技术追溯”区域。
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
    ['cockpit', '研究驾驶舱'], ['admission', '机会发现'], ['industry', '产业研究'],
    ['company', '公司研究'], ['aiCenter', 'AI研究中心'], ['decisions', '决策审阅'],
    ['verification', '跟踪验证'], ['system', '系统与研究管理'],
  ];
  const css = document.createElement('style');
  css.textContent = `
    .rw-view{display:none}.rw-view.active{display:block}
    .rw-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}
    .rw-note{color:var(--muted);font-size:12px;margin:6px 0 12px;line-height:1.6}
    .rw-empty{border:1px dashed var(--line);border-radius:10px;padding:14px;color:var(--muted)}
    .rw-click{cursor:pointer}.rw-click:hover{background:rgba(104,167,255,.08)}
    .rw-pre{white-space:pre-wrap;word-break:break-word;max-height:340px;overflow:auto}
    .rw-key{width:min(420px,100%);min-width:220px}
    .rw-tech{margin-top:10px;border-top:1px dashed var(--line);padding-top:8px}
    .rw-tech summary{cursor:pointer;color:var(--muted);font-size:12px}
    .rw-help{font-size:12px;color:var(--muted);margin:2px 0 0;line-height:1.55}
    .rw-metric{border:1px solid var(--line);border-radius:8px;padding:10px;margin-bottom:8px}
    .rw-metric b{font-size:15px}
    .rw-flag{display:inline-block;font-size:11px;padding:1px 6px;border:1px solid var(--line);border-radius:6px;margin-left:6px;color:var(--muted)}
  `;
  document.head.appendChild(css);

  /* 八视图是唯一产品导航；底层面板整体移除，数据与接口保持原样。 */
  Array.from(panels.querySelectorAll(':scope > section.workspace-panel')).forEach(p => {
    p.classList.remove('active');
    p.remove();
  });
  Array.from(nav.querySelectorAll('button')).forEach(b => b.remove());

  const root = document.createElement('section');
  root.className = 'workspace-panel active';
  root.id = 'panel-researchWorkspace';
  root.innerHTML = '<div class="panel-heading"><h2>自主投资研究决策工作台</h2>' +
    '<span class="panel-caption">发现 → 研究 → 判断 → 审阅 → 验证；全部来自本地正式库与真实模型调用</span></div>' +
    '<div class="rw-head"><span class="rw-note" id="rwCurrent">当前视图：研究驾驶舱</span>' +
    '<button type="button" id="rwRefresh" class="nav029-subtab">刷新数据</button></div>' +
    VIEWS.map(([id, label], i) => '<div class="rw-view' + (i === 0 ? ' active' : '') +
      '" id="rw-view-' + id + '"><div id="rw-body-' + id + '"><div class="empty">正在读取真实数据…</div></div></div>').join('');
  panels.insertBefore(root, panels.firstChild);
  const tabbar = document.createElement('div');
  tabbar.className = 'nav029-subnav';
  tabbar.setAttribute('role', 'tablist');
  tabbar.setAttribute('aria-label', '核心工作视图');
  tabbar.innerHTML = VIEWS.map(([id, label], i) => '<button type="button" class="nav029-subtab' +
    (i === 0 ? ' active' : '') + '" data-rwview="' + id + '" role="tab">' + label + '</button>').join('');
  nav.appendChild(tabbar);

  const state = {}, detailCache = {};

  /* ===================== 统一术语与指标解释 ===================== */
  const G = {
    source: {
      '019_opportunity': '自动机会发现', '026_candidate': '人工候选研究', '026_manual': '人工发起研究',
      '020_deep': '深度研究', 'manual': '人工录入', 'manual_input': '人工录入',
    },
    flow: {
      ok: '运行正常', success: '最近一次运行成功', idle: '空闲', running: '正在运行',
      partial: '部分完成，仍有缺口', error: '运行异常', failed: '运行失败',
    },
    adm: {
      auto_research: '符合深度研究门槛', pending_evidence: '等待补充关键证据',
      not_admitted: '未达到准入要求', excluded: '已排除',
      eligible_020: '符合深度研究门槛',
    },
    task: {
      queued: '等待研究', running: '研究进行中', success: '研究已完成',
      partial_success: '部分完成，仍有研究缺口', failed: '研究失败', error: '研究异常',
    },
    mode: {
      auto: '自动选择模型', local: '仅使用本地模型', deepseek: '优先使用深度模型',
      inherit: '跟随全局默认',
    },
    step: {
      identify_questions: '识别研究问题', gather_evidence: '收集证据',
      check_gaps: '检查证据缺口', counter_argument: '反向检验投资逻辑',
      synthesize: '形成综合研究结论', deep_synthesis: '形成综合研究结论',
      deep_research: '公司深度研究', config_test: '连接测试（非研究调用）',
      model_call: '模型研判',
    },
    tier: { A: 'A级（证据较完整）', B: 'B级（证据部分完整）', C: 'C级（证据不足）' },
    strategy: {
      turnaround: '困境反转', value: '价值低估', growth: '成长',
      institutional_flow: '资金关注',
    },
    evidence: {
      FACT: '已核实事实', INFERENCE: '分析推断', HYPOTHESIS: '待验证假设',
      UNKNOWN: '无法判断',
    },
    price: {
      no_future_data: '尚无完整的未来行情数据', mature: '跟踪期已完成',
      pending: '跟踪数据待更新', review_required: '价格表现待复核',
    },
    logic: {
      no_future_data: '投资逻辑尚无完整验证期', mature: '投资逻辑已完成验证',
      review_required: '投资逻辑待人工复核', awaiting_review: '投资逻辑待人工复核',
      pending: '投资逻辑待验证',
    },
  };
  /* 产业指标：原始代码 -> 中文名称 + 通俗解释 + 方向含义 */
  const IND = {
    INDPROSP_CORN_PRICE: ['玉米期货价格', '玉米主力合约最新价格，反映饲料成本与种植环节价格水平。', '价格上涨通常抬高养殖饲料成本。'],
    INDPROSP_COTTON_PRICE: ['棉花期货价格', '棉花主力合约最新价格，反映纺织原料成本。', '价格上涨通常压缩下游纺织利润。'],
    INDPROSP_EGG_PRICE: ['鸡蛋价格', '鸡蛋现货最新报价。', '价格上涨反映蛋鸡养殖环节景气改善。'],
    INDPROSP_HOG_FUTURE_PRICE: ['生猪期货价格', '生猪主力合约最新价格，反映市场对后续猪价的预期。', '价格上涨改善养殖端盈利预期。'],
    INDPROSP_HOG_HOG_BREEDING_SOW: ['能繁母猪存栏量', '能繁母猪存栏是生猪供给的领先指标，决定未来约十个月的出栏能力。', '存栏下降通常预示后续供给收缩。'],
    INDPROSP_HOG_HOG_COST_CORN: ['生猪饲料玉米成本', '养殖饲料中玉米的成本口径。', '成本上升压缩养殖利润。'],
    INDPROSP_HOG_HOG_COST_SOYMEAL: ['生猪饲料豆粕成本', '养殖饲料中豆粕的成本口径。', '成本上升压缩养殖利润。'],
    INDPROSP_HOG_HOG_FROZEN_PORK: ['冻猪肉库存', '冻猪肉库存量，反映屠宰与流通环节的库存压力。', '库存上升通常表示短期供给偏宽松。'],
    INDPROSP_HOG_HOG_FUTURE_LH: ['生猪期货价格', '生猪期货合约最新价格。', '价格上涨改善养殖端盈利预期。'],
    INDPROSP_HOG_HOG_GRAIN_RATIO: ['猪粮比价', '生猪价格与玉米价格的比值，衡量养殖盈亏平衡位置。', '比价高于盈亏线表示养殖盈利改善。'],
    INDPROSP_HOG_HOG_PRICE_PIGLET: ['仔猪价格', '仔猪最新报价，反映补栏意愿。', '价格上涨表示养殖户补栏积极性提高。'],
    INDPROSP_HOG_HOG_PRICE_SOW: ['母猪价格', '母猪最新报价，反映产能扩张意愿。', '价格上涨表示产能补栏意愿增强。'],
    INDPROSP_HOG_HOG_PRICE_WA: ['白条猪价格', '白条猪批发价格，反映下游猪肉消费需求。', '价格上涨表示终端需求改善。'],
    INDPROSP_HOG_HOG_WAREHOUSE: ['生猪期货仓单量', '期货仓单数量。该指标计量口径尚未确认，仅供参考，不作为投资判断依据。', '仓单增加表示可交割供给增加。'],
    INDPROSP_HOG_HOG_WEEKLY_DEAL_PRICE: ['生猪周度成交价', '一周内生猪实际成交均价。', '价格上涨反映当期供需改善。'],
    INDPROSP_HOG_HOG_WEEKLY_DEAL_WEIGHT: ['生猪周度出栏均重', '一周内出栏生猪的平均体重。', '均重上升可能表示压栏，后续供给压力增加。'],
    INDPROSP_HOG_HOG_WEEKLY_PRICE: ['生猪周度价格指数', '按周编制的生猪价格指数。', '指数上升表示猪价整体走强。'],
    INDPROSP_HOG_HOG_WHITE_CARCASS: ['白条肉价格', '白条肉最新报价。', '价格上涨反映下游消费改善。'],
    INDPROSP_PALMOIL_PRICE: ['棕榈油期货价格', '棕榈油主力合约最新价格。', '价格上涨抬高食品加工与油脂化工成本。'],
    INDPROSP_SOYMEAL_PRICE: ['豆粕期货价格', '豆粕主力合约最新价格，饲料主要蛋白原料。', '价格上涨抬高养殖饲料成本。'],
    INDPROSP_SUGAR_PRICE: ['白糖期货价格', '白糖主力合约最新价格。', '价格上涨反映糖价景气改善。'],
    INDPROSP_ETHYLENEGLYCOL_PRICE: ['乙二醇期货价格', '乙二醇主力合约最新价格，化纤原料。', '价格上涨提高下游聚酯成本。'],
    INDPROSP_LLDPE_PRICE: ['线性低密度聚乙烯价格', '塑料期货主力合约最新价格。', '价格上涨反映塑料原料景气变化。'],
    INDPROSP_MACRO_PPI_YOY: ['工业生产者出厂价格同比', 'PPI 同比：本期出厂价格与上年同期比较的涨跌幅。', '同比由负转正表示工业品价格景气改善。'],
    INDPROSP_METHANOL_PRICE: ['甲醇期货价格', '甲醇主力合约最新价格。', '价格上涨反映煤化工原料景气变化。'],
    INDPROSP_POLYPROPYLENE_PRICE: ['聚丙烯期货价格', '聚丙烯主力合约最新价格。', '价格上涨提高下游塑料制品成本。'],
    INDPROSP_PTA_PRICE: ['PTA期货价格', 'PTA 主力合约最新价格，聚酯产业链原料。', '价格上涨提高涤纶长丝成本。'],
    INDPROSP_PVC_PRICE: ['PVC期货价格', 'PVC 主力合约最新价格。', '价格上涨反映氯碱产业链景气变化。'],
    INDPROSP_RUBBER_PRICE: ['天然橡胶期货价格', '天然橡胶主力合约最新价格。', '价格上涨提高轮胎等下游成本。'],
    INDPROSP_SODAASH_PRICE: ['纯碱期货价格', '纯碱主力合约最新价格，玻璃上游原料。', '价格上涨提高玻璃生产成本。'],
    INDPROSP_ALUMINUM_PRICE: ['沪铝期货价格', '铝主力合约最新价格。', '价格上涨改善铝冶炼环节盈利。'],
    INDPROSP_COPPER_PRICE: ['沪铜期货价格', '铜主力合约最新价格。', '价格上涨通常反映工业需求预期改善。'],
    INDPROSP_GOLD_PRICE: ['黄金价格', '黄金最新价格。', '价格上涨通常反映避险或利率预期变化。'],
    INDPROSP_NICKEL_PRICE: ['沪镍期货价格', '镍主力合约最新价格。', '价格上涨反映不锈钢产业链需求变化。'],
    INDPROSP_SILVER_PRICE: ['白银价格', '白银最新价格。', '价格同时受工业需求与贵金属属性影响。'],
    INDPROSP_ZINC_PRICE: ['沪锌期货价格', '锌主力合约最新价格。', '价格上涨改善锌冶炼盈利。'],
    INDPROSP_FERROSILICON_PRICE: ['硅铁期货价格', '硅铁主力合约最新价格，炼钢合金料。', '价格上涨反映钢铁合金需求变化。'],
    INDPROSP_HOTROLL_PRICE: ['热轧卷板期货价格', '热卷主力合约最新价格，反映板材需求。', '价格上涨反映制造业用钢需求改善。'],
    INDPROSP_IRONORE_PRICE: ['铁矿石期货价格', '铁矿石主力合约最新价格。', '价格上涨提高钢厂原料成本。'],
    INDPROSP_REBAR_PRICE: ['螺纹钢期货价格', '螺纹钢主力合约最新价格，反映建筑用钢需求。', '价格上涨反映基建与地产用钢预期改善。'],
    INDPROSP_SILICOMANGANESE_PRICE: ['锰硅期货价格', '锰硅主力合约最新价格，炼钢合金料。', '价格上涨反映钢铁合金需求变化。'],
    INDPROSP_COKE_PRICE: ['焦炭期货价格', '焦炭主力合约最新价格。', '价格上涨提高钢厂成本、改善焦化利润。'],
    INDPROSP_COKINGCOAL_PRICE: ['焦煤期货价格', '焦煤主力合约最新价格。', '价格上涨提高焦化厂原料成本。'],
    INDPROSP_GLASS_PRICE: ['玻璃期货价格', '玻璃主力合约最新价格。', '价格上涨反映玻璃供需改善。'],
    INDPROSP_MACRO_PMI_MANUFACTURING: ['制造业采购经理指数', 'PMI 是制造业景气扩散指数，50 为荣枯分界线。', '高于 50 表示制造业整体扩张，低于 50 表示收缩。'],
    INDPROSP_CRUDE_PRICE: ['原油期货价格', '原油主力合约最新价格。', '价格上涨提高化工与运输成本。'],
    INDPROSP_MACRO_CPI_YOY: ['居民消费价格同比', 'CPI 同比：本期居民消费价格与上年同期比较的涨跌幅。', '同比上升表示消费端物价涨幅扩大。'],
  };
  const IND_FALLBACK = ['期货库存指标', '交易所或行业库存数据。具体品种与计量口径尚未确认，仅作参考，不作为投资判断依据。', '库存上升通常表示供给宽松或需求偏弱。'];
  const FIN = {
    revenue_yoy_cum: ['营业收入累计同比', '与上年同期累计营业收入比较的增长幅度', '%', '年初至报告期末'],
    parent_np_yoy_cum: ['归母净利润累计同比', '与上年同期归母净利润比较的增长幅度', '%', '年初至报告期末'],
    deduct_np_yoy_cum: ['扣非净利润累计同比', '扣除经常性损益后，与上年同期比较的增长幅度', '%', '年初至报告期末'],
    gross_margin_cum: ['累计毛利率', '毛利占营业收入的比例，反映产品盈利空间', '%', '年初至报告期末'],
    net_margin_cum: ['累计净利率', '净利润占营业收入的比例', '%', '年初至报告期末'],
    roe_cum: ['累计净资产收益率', '净利润相对股东权益的回报率', '%', '年初至报告期末'],
    roa_cum: ['累计总资产收益率', '净利润相对总资产的回报率', '%', '年初至报告期末'],
    revenue_q_yoy: ['单季营业收入同比', '本季度收入与上年同期同一季度比较；单季值由累计值差分得到', '%', '单个季度'],
    parent_np_q_yoy: ['单季归母净利润同比', '本季度归母净利润与上年同期同一季度比较；单季值由累计值差分得到', '%', '单个季度'],
    cfo_to_parent_np: ['经营现金流与归母净利润之比', '经营活动现金净流入 ÷ 归母净利润，衡量利润有多少转化为现金', '倍', '年初至报告期末'],
    cfo_to_revenue: ['经营现金流与营业收入之比', '经营活动现金净流入 ÷ 营业收入，衡量收入的现金含量', '倍', '年初至报告期末'],
    accounts_receivable_yoy: ['应收账款同比', '应收账款与上年同期比较的增幅；增幅明显高于收入时需关注回款质量', '%', '相对上年同期'],
    inventory_yoy: ['存货同比', '存货与上年同期比较的增幅；需结合销售情况判断是否存在积压', '%', '相对上年同期'],
    debt_ratio: ['资产负债率', '总负债占总资产的比例，衡量财务杠杆水平', '%', '报告期末时点'],
    current_ratio: ['流动比率', '流动资产 ÷ 流动负债，衡量短期偿债能力', '倍', '报告期末时点'],
    quick_ratio: ['速动比率', '（流动资产-存货）÷ 流动负债，更严格地衡量短期偿债能力', '倍', '报告期末时点'],
    cash_to_short_term_debt: ['货币资金与短期债务之比', '货币资金 ÷ 短期有息债务，衡量短期债务覆盖能力', '倍', '报告期末时点'],
  };
  const VAL = {
    VALUATION_PE_TTM: ['市盈率', '总市值 ÷ 最近12个月归母净利润；数值越高表示市场给出的估值越贵', '倍', '最近12个月'],
    VALUATION_PB_MRQ: ['市净率', '总市值 ÷ 最近一期净资产；适用于资产较重行业，需结合盈利水平看', '倍', '最近一期财报'],
    VALUATION_PS_TTM: ['市销率', '总市值 ÷ 最近12个月营业收入；常用于盈利波动较大的成长期公司', '倍', '最近12个月'],
    VALUATION_PCF_NCF_TTM: ['市现率', '总市值 ÷ 最近12个月经营现金流；衡量现金流定价水平', '倍', '最近12个月'],
  };

  const B = (map, v, fallback) => (v != null && map[v] != null) ? map[v] : (fallback || ((v == null || v === '') ? '—' : String(v)));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const json = x => { try { return JSON.stringify(x, null, 2); } catch (_) { return String(x); } };
  const kv = items => '<div class="grid">' + items.map(([k, v]) =>
    '<div class="card"><div class="k">' + esc(k) + '</div><div class="v small">' + esc(v ?? '—') + '</div></div>').join('') + '</div>';
  const note = t => '<p class="rw-note">' + esc(t) + '</p>';
  const help = t => '<p class="rw-help">' + esc(t) + '</p>';
  const tech = (title, content) => '<details class="rw-tech"><summary>技术追溯：' + esc(title) + '（判断投资结论无需阅读）</summary>' +
    '<pre class="k rw-pre">' + esc(typeof content === 'string' ? content : json(content)) + '</pre></details>';
  const card = (title, body, status) => '<div class="card" style="margin-bottom:12px"><div class="top"><b>' +
    esc(title) + '</b>' + (status ? '<span class="pill">' + esc(status) + '</span>' : '') +
    '</div><div style="margin-top:8px">' + body + '</div></div>';
  const table = (rows, cols) => (!rows || !rows.length) ? '<div class="rw-empty">当前无真实记录</div>' :
    '<div class="tablebox"><table><thead><tr>' + cols.map(c => '<th>' + esc(c[0]) + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(r => '<tr' + (cols.some(c => c[2] === 'click') ? ' class="rw-click"' : '') + '>' +
      cols.map(c => '<td>' + esc(typeof c[1] === 'function' ? c[1](r) : (r[c[1]] ?? '—')) + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
  const sum = o => Object.values(o || {}).reduce((a, b) => a + Number(b || 0), 0);
  const err = k => state[k] && state[k].error ? '<div class="k" style="color:#fca5a5">' + esc(state[k].error) + '</div>' : '';
  const scoreText = v => (v == null || v === '—') ? '—' :
    Number(v).toFixed(2) + '（证据完整度评分，1.00 为最高；不是投资收益率）';
  const TASK_NAME = { '19': '机会发现', '20': '深度研究', '21': '研究优先级', '23': '历史信号验证',
    '24': '产业数据发现', '25': '行业机会分析', '26': '候选公司验证' };
  const standardizeMetrics = s => String(s || '')
    .replace(/DEV_TASK_0(19|20|21|23|24|25|26)\/0?(19|20|21|23|24|25|26)/g, (m, a, b) =>
      (TASK_NAME[a] || m) + '/' + (TASK_NAME[b] || m))
    .replace(/DEV_TASK_0(19|20|21|23|24|25|26)/g, (m, n) => TASK_NAME[n] || m)
    .replace(/沿用0(19|20|21|23|24|25|26)/g, (m, n) => (TASK_NAME[n] || m) + '结论')
    .replace(/0(19|20|21|23|24|25|26)已(评|排除|研究)/g, (m, n, v) => (TASK_NAME[n] || m) + '已' + v)
    .replace(/PE-TTM/g, '市盈率').replace(/PB-MRQ/g, '市净率')
    .replace(/PS-TTM/g, '市销率').replace(/PCF-NCF-TTM/g, '市现率')
    .replace(/\bYoY\b/g, '同比').replace(/\bQoQ\b/g, '环比')
    .replace(/\bTTM\b/g, '最近12个月');
  const plainReason = s => standardizeMetrics(String(s || '')
    .replace(/任务类型=[a-z_]+/g, '')
    .replace(/counter_argument/g, '反向检验投资逻辑')
    .replace(/deep_synthesis/g, '形成综合研究结论')
    .replace(/deep_research/g, '公司深度研究')
    .replace(/config_test/g, '连接测试')
    .replace(/balanced自动选择/g, '按任务复杂度自动选择'));
  async function request(path, options) {
    const r = await fetch(API + path + (path.includes('?') ? '&' : '?') + 't=' + Date.now(),
      Object.assign({ cache: 'no-store' }, options || {}));
    const d = await r.json().catch(() => ({ detail: 'HTTP ' + r.status }));
    if (!r.ok) throw new Error(typeof d.detail === 'string' ? d.detail : ('HTTP ' + r.status));
    return d;
  }
  const get = path => request(path);
  const postLocal = (path, body, method) => request(path, {
    method: method || 'POST', headers: { 'Content-Type': 'application/json', 'X-ASHARE-LOCAL-CONFIG': '1' },
    body: method === 'DELETE' ? undefined : JSON.stringify(body || {}),
  });

  /* ===================== 视图一：研究驾驶舱 ===================== */
  function cockpit() {
    const ai = state.ai || {}, model = state.model || {}, adm = state.admission || {};
    const tasks = state.tasks?.items || [], dec = state.decisions || {}, items = dec.items || [];
    const tr = state.tracking || {}, m = state.market?.market_environment || {};
    const aut = state.autonomous || {};
    const pending = items.filter(x => x.status === '重点观察');
    let h = card('今天市场在发生什么', kv([
      ['市场状态', m.regime || '—'], ['市场环境评分', m.score ?? '—'], ['分析日', state.market?.analysis_date || '—'],
      ['主要依据', ((m.reasons || [])[0] || '—').slice(0, 52)],
    ]) + note('市场环境评分由上涨广度、趋势、量能等分项按既定规则合成，只描述当前市场状态，不是个股推荐依据。'), '本地实时');
    const chain = state.chainOverview || {}, bc = chain.business_counts || {}, ep = chain.entry_paths || {};
    h += card('研究业务链路总览', note('系统支持两条研究入口：产业驱动（自上而下）与市场扫描（自下而上），最终汇入统一的研究、决策与跟踪体系。以下数字来自真实业务记录。') +
      kv([
        ['产业研究主题', bc.industry_themes ?? 0],
        ['产业研究结论', bc.industry_assessments ?? 0],
        ['产业发现的候选公司', bc.industry_candidate_companies ?? 0],
        ['研究对象', bc.research_subjects ?? 0],
        ['深度研究任务', bc.research_tasks ?? 0],
        ['已形成研究结论', bc.research_results ?? 0],
        ['AI研究成果', bc.ai_synthesis_success ?? 0],
        ['投资决策', bc.decisions ?? 0],
        ['跟踪记录', bc.tracking_records ?? 0],
      ]) + '<div class="rw-help">产业驱动入口：' + esc(ep.industry_driven?.description || '—') + '</div>' +
      '<div class="rw-help">市场扫描入口：' + esc(ep.market_scan?.description || '—') + '</div>', '两条路径');
    h += card('系统发现了什么 / 研究了什么', kv([
      ['已完成准入判断的机会', sum(adm.counts)], ['自动进入深度研究', adm.counts?.auto_research || 0],
      ['等待补充关键证据', adm.counts?.pending_evidence || 0], ['研究任务', tasks.length],
      ['AI研判完成', ai.counts?.success || 0], ['AI研判异常', ai.counts?.error || 0],
    ]) + note('“符合条件”只表示证据达到本研究系统的事先门槛，不等于投资决策。'));
    h += card('自动研究发现的研究任务', kv([
      ['已创建的自动研究任务', aut.auto_019_tasks_with_opportunity ?? 0],
      ['符合门槛、可进入研究', aut.eligible_remaining ?? 0],
      ['等待研究', aut.task_counts?.queued || 0], ['研究进行中', aut.task_counts?.running || 0],
      ['部分完成，仍有研究缺口', aut.task_counts?.partial_success || 0],
      ['研究失败', aut.task_counts?.failed || 0],
      ['最近完成', aut.recent?.[0] ? (aut.recent[0].code + ' · ' + B(G.task, aut.recent[0].task_status)) : '—'],
    ]) + '<div class="toolbar"><button id="rwAutoRun">从合格机会启动一项深度研究</button>' +
      '<span id="rwAutoMsg" class="k">只处理已达到既定证据门槛、且尚未建立研究任务的机会</span></div>' +
      table((aut.recent || []).slice(0, 5).map(x => ({ code: x.code, status: B(G.task, x.task_status),
        decision: x.decision_status || '尚未形成', time: x.created_at })),
        [['股票', 'code'], ['研究状态', 'status'], ['决策结论', 'decision'], ['时间', 'time']]) +
      tech('自动研究批次与任务编号', (aut.recent || []).slice(0, 5).map(x =>
        ({ code: x.code, opportunity_id: x.opportunity_id, research_task_id: x.task_id, source_type: x.source_type, model: x.model_used }))),
      '真实运行记录');
    h += card('系统得出了什么判断', table(items.slice(0, 6).map(x => ({ code: x.code, name: x.stock_name,
      status: x.status, date: x.decision_date, logic: (x.core_logic || '').slice(0, 70) })),
      [['代码', 'code'], ['名称', 'name'], ['判断', 'status'], ['日期', 'date'], ['核心逻辑', 'logic']]) +
      note('正式推荐 ' + (dec.counts?.['正式推荐'] || 0) + ' 条 · 重点观察 ' +
      (dec.counts?.['重点观察'] || 0) + ' 条 · 暂不推荐 ' + (dec.counts?.['暂不推荐'] || 0) +
      ' 条。以上为研究结论，不构成买卖建议。'));
    h += card('哪些事项需要人工审阅', kv([
      ['等待补充关键证据的机会', adm.counts?.pending_evidence || 0], ['重点观察决策', pending.length],
      ['研究失败待处理', tasks.filter(t => t.status === 'error' || t.status === 'failed').length],
      ['投资逻辑待人工复核', (tr.items || []).filter(x => x.logic_state === 'review_required').length],
    ]));
    h += card('过去的判断验证得如何', kv([
      ['决策跟踪记录', (tr.items || []).length],
      ['尚无完整的未来行情数据', tr.states?.no_future_data || 0],
      ['跟踪期已完成', tr.states?.mature || 0],
      ['机会数据待复核', state.oppTrack?.pending_changes ?? '—'],
    ]) + note('跟踪期尚未走完时显示“尚无完整未来行情数据”，这是数据成熟度提示，不是系统故障；股价表现与投资逻辑验证分开记录。'));
    h += card('模型使用与运行边界', kv([
      ['全局默认策略', B(G.mode, model.global_policy?.mode)],
      ['深度模型服务', model.deepseek_configured ? '已配置' : '未配置'],
      ['本地模型', model.local_model || '—'], ['数据更新流程', B(G.flow, state.pipeline?.status)],
    ]) + note('研究结论由证据与规则共同形成，模型只承担分析环节，不替代人工审阅。'));
    setTimeout(() => {
      const btn = document.getElementById('rwAutoRun');
      if (!btn) return;
      btn.onclick = async () => {
        const msg = document.getElementById('rwAutoMsg');
        msg.textContent = '正在执行自动研究…';
        try {
          const r = await postLocal('/api/autonomous/run', { limit: 1, mode: 'auto' });
          msg.textContent = r.executed ? ('已执行 ' + r.executed + ' 项 · ' +
            B(G.task, r.items[0].task?.status) + ' · ' + (r.items[0].decision?.status || '尚未形成决策')) :
            '当前没有符合门槛、且尚未建立研究任务的机会';
          await loadAll(); showView('cockpit');
        } catch (e) { msg.textContent = '失败：' + e.message; }
      };
    }, 0);
    return h + err('market') + err('admission') + err('tasks') + err('decisions') + err('tracking') + err('autonomous') + err('chainOverview');
  }

  /* ===================== 视图二：机会发现 ===================== */
  function admission() {
    const a = state.admission || {}, cfg = a.config || {};
    const items = state.admissionItems?.items || state.opportunities?.items || [];
    let h = card('机会分级准入', kv([
      ['已完成准入判断', sum(a.counts)], ['符合深度研究门槛', a.counts?.auto_research || 0],
      ['等待补充关键证据', a.counts?.pending_evidence || 0], ['每次最多启动', cfg.max_auto_per_run || 0],
    ]) + note('准入门槛：A级机会优先级 + 关键事实、支撑证据、反面证据、风险、成立与失效条件、跟踪指标、因果链、财务覆盖均达到既定要求。允许零机会通过，不为凑数量放宽标准。'), '严格门槛');
    h += '<div class="toolbar"><button id="rwAdmRun">按现有证据重新判定</button>' +
      '<button id="rwAdmStudy">自动研究一项合格机会</button><span id="rwAdmMsg" class="k"></span></div>';
    h += card('正式机会池：来源、准入与研究进度', table(items.map(x => ({
      code: x.code, name: x.stock_name, strategy: B(G.strategy, x.strategy),
      date: x.discovery_date, tier: B(G.tier, x.priority_tier),
      decision: B(G.adm, x.admission_decision, '尚未判定'), score: scoreText(x.admission_score),
      source: B(G.source, x.source_type), task: x.task_id ? B(G.task, x.task_status) : '尚未建立研究任务',
    })),
      [['代码', 'code'], ['名称', 'name'], ['发现线索', 'strategy'], ['发现日', 'date'],
       ['证据级别', 'tier'], ['准入结果', 'decision'], ['证据评分', 'score'], ['机会来源', 'source'],
       ['研究进度', 'task']]) +
      note('证据评分衡量证据完整程度，1.00 为最高；它不代表上涨概率或预期收益。点击行可查看准入理由与证据缺口。') +
      tech('机会与任务编号', items.slice(0, 20).map(x =>
        ({ opportunity_id: x.opportunity_id, research_task_id: x.task_id, source_type: x.source_type }))));
    setTimeout(() => {
      const b = document.getElementById('rwAdmRun');
      if (b) b.onclick = async () => {
        document.getElementById('rwAdmMsg').textContent = '正在判定…';
        try { const r = await postLocal('/api/admission/run', {});
          document.getElementById('rwAdmMsg').textContent = '已判定 ' + r.evaluated + ' 条'; await loadAll(); }
        catch (e) { document.getElementById('rwAdmMsg').textContent = '失败：' + e.message; }
      };
      const as = document.getElementById('rwAdmStudy');
      if (as) as.onclick = async () => {
        const msg = document.getElementById('rwAdmMsg');
        msg.textContent = '正在执行自动研究…';
        try { const r = await postLocal('/api/autonomous/run', { limit: 1, mode: 'auto' });
          msg.textContent = r.executed ? ('研究任务：' + B(G.task, r.items[0].task?.status) +
            ' · 决策 ' + (r.items[0].decision?.status || '尚未形成')) :
            '当前没有符合门槛、且尚未建立研究任务的机会';
          await loadAll(); showView('admission'); }
        catch (e) { msg.textContent = '失败：' + e.message; }
      };
      document.querySelectorAll('#rw-body-admission .tablebox tbody tr').forEach((tr, i) => {
        tr.onclick = () => {
          const it = items[i]; if (!it) return;
          document.getElementById('rwAdmMsg').textContent = it.stock_name + ' · ' +
            B(G.adm, it.admission_decision, '尚未判定') + ' · 依据：' +
            ((it.admission_reasons || []).slice(0, 3).join(' / ') || '暂无') +
            ' · 研究进度：' + (it.task_id ? B(G.task, it.task_status) : '尚未建立研究任务');
        };
      });
    }, 0);
    return h + err('admission') + err('admissionItems') + err('opportunities');
  }

  /* ===================== 视图三：产业研究 ===================== */
  function industryMetric(m) {
    const info = IND[m.code] || IND_FALLBACK;
    const unit = m.unit && String(m.unit).includes('待确认') ? '计量口径待确认' : (m.unit || '单位未标注');
    const chg = (m.change_pct == null) ? '无可比的前一条有效记录' :
      ((Number(m.change_pct) > 0 ? '上升 ' : Number(m.change_pct) < 0 ? '下降 ' : '持平 ') +
       Math.abs(Number(m.change_pct)).toFixed(2) + '%（相对上一条有效记录，间隔不固定）');
    const source = String(m.source || '来源未标注').replace(/0[0-9]{2}\s*独立产业库/g, '独立产业数据库').replace(/DEV_TASK_[0-9]+/g, '');
    return '<div class="rw-metric"><b>' + esc(info[0]) + '</b><span class="rw-flag">' + esc(chg) + '</span>' +
      '<div class="v small">' + esc(m.latest ?? '—') + ' ' + esc(unit) + '</div>' +
      help(info[1] + ' ' + info[2]) +
      help('数据截止日：' + (m.as_of || '未标注') + '；数据来源：' + source +
        '；样本范围：该数据源公开可得的最新有效记录，非全行业普查。') +
      (String(m.unit || '').includes('待确认') ? help('注意：该指标计量口径尚未确认，仅作参考，不作为投资判断依据。') : '') +
      '</div>';
  }
  function industry() {
    const d = state.industry || {}, list = d.industries || [];
    const chain = state.chainIndustries || {}, themes = chain.industries || [];
    let h = '';
    h += card('产业研究主题与初步结论', note('每个主题来自已完成的产业研究记录；结论按“已核实事实 / 分析推断 / 待验证假设”分级。产业指标变化不等于公司受益结论，需在公司研究与证据核验中验证。') +
      (themes.length ? themes.slice(0, 10).map(t => '<div class="rw-metric" style="margin-bottom:12px"><div class="top"><b>' +
        esc(t.industry) + '</b><span class="panel-caption">研究排序 ' + esc(t.rank_025 ?? '—') +
        ' · 阶段 ' + esc(standardizeMetrics(t.stage_025)) + ' · 关联候选公司 ' + (t.candidate_companies || []).length +
        ' 家 · 已进入公司研究 ' + (t.research_subjects || []).length + ' 家</span></div>' +
        '<div style="margin-top:8px"><div class="rw-help">当前变化：' + esc(standardizeMetrics(t.direction)) + '</div>' +
        '<div class="rw-help">主要风险：' + esc(standardizeMetrics(t.key_risk)) + '</div>' +
        '<div class="rw-help">判断失效条件：' + esc(standardizeMetrics(t.invalidation)) + '</div>' +
        '<div class="rw-help">数据截止：' + esc(t.as_of || '—') + ' · 依据：' + esc(standardizeMetrics(t.evidence_source)) + '</div>' +
        (t.facts?.length ? '<h3>已核实事实</h3><ul class="panel-caption">' + t.facts.slice(0, 3).map(x =>
          '<li>' + esc(standardizeMetrics(x.conclusion || x)) + '（' + esc(x.as_of || '') + '）</li>').join('') + '</ul>' : '') +
        (t.inferences?.length ? '<h3>分析推断</h3><ul class="panel-caption">' + t.inferences.slice(0, 2).map(x =>
          '<li>' + esc(standardizeMetrics(x.conclusion || x)) + '</li>').join('') + '</ul>' : '') +
        (t.hypotheses?.length ? '<h3>待验证假设</h3><ul class="panel-caption">' + t.hypotheses.slice(0, 2).map(x =>
          '<li>' + esc(standardizeMetrics(x.conclusion || x)) + '</li>').join('') + '</ul>' : '') +
        (t.candidate_companies?.length ? '<details class="rw-more"><summary>查看该主题关联的候选公司</summary>' +
          '<div class="rw-help">' + t.candidate_companies.map(c => esc(c)).join(' · ') + '</div></details>' : '') +
        '</div></div>').join('') : '<div class="rw-empty">当前没有可展示的产业主题研究结论。</div>'), themes.length + ' 个主题');
    let metrics = note('以下为本地产业数据库中可核对的公开指标，按行业分类分组。指标变化率是相对数据库中上一条有效记录，不是固定日、周或月的同比/环比；数据间隔不固定。当前行业覆盖有限，没有数据的行业不做填充。');
    if (!list.length) metrics += '<div class="rw-empty">当前没有可核对的产业指标，待数据补充后再展示。</div>';
    list.slice(0, 15).forEach(ind => {
      const ms = ind.indicators || [];
      const head = '<div class="top"><b>' + esc(ind.industry) + '</b><span class="panel-caption">' +
        ms.length + ' 项指标 · 最新数据日 ' + esc(ind.as_of || '未标注') +
        ' · 已映射上市公司 ' + esc(ind.companies_mapped ?? '—') + ' 家</span></div>';
      const shown = ms.slice(0, 8), rest = ms.slice(8);
      metrics += '<div class="rw-metric" style="margin-bottom:14px">' + head +
        '<div style="margin-top:10px">' +
        (shown.length ? shown.map(industryMetric).join('') : '<div class="rw-empty">该行业暂无可核对指标，不生成推断数据。</div>') +
        (rest.length ? '<details class="rw-more"><summary>查看该行业另外 ' + rest.length + ' 项指标</summary>' +
          '<div style="margin-top:10px">' + rest.map(industryMetric).join('') + '</div></details>' : '') +
        tech('原始指标代码', ms.map(m => ({ indicator_code: m.code, value: m.latest, unit: m.unit, as_of: m.as_of }))) +
        '</div></div>';
    });
    return h + card('产业景气与可核对指标', metrics, list.length + ' 个行业 · ' +
      (d.indicator_count ?? sum(list.map(x => (x.indicators || []).length))) + ' 项指标') +
      err('industry') + err('chainIndustries');
  }

  /* ===================== 视图四：公司研究 ===================== */
  function valuationHtml(r) {
    const v = r.valuation_change || {}, inds = Object.entries(v.indicators || {});
    if (!inds.length) return note('当前没有可用估值记录，不生成估值判断。');
    const rows = inds.map(([key, x]) => {
      const info = VAL[key] || [x.label || '估值指标', '按本地历史估值数据计算。', '倍', '见数据截止日'];
      const q = x.historical_quantile || {}, c20 = ((x.changes || {}).change_20d || {});
      return '<tr><td>' + esc(info[0]) + '<div class="rw-help">' + esc(info[1]) + '</div></td>' +
        '<td>' + esc(x.latest_valid?.value ?? '—') + '<div class="rw-help">截止 ' + esc(x.latest_valid?.date || '—') + ' · ' + esc(info[3]) + '</div></td>' +
        '<td>' + esc(c20.value_pct == null ? '无可比数据' : (c20.value_pct > 0 ? '上升 ' : '下降 ') + Math.abs(c20.value_pct).toFixed(2) + '%') +
        '<div class="rw-help">对比 ' + esc(c20.base_date || '—') + '（约20个交易日）</div></td>' +
        '<td>' + esc(q.percentile == null ? '样本不足' : Number(q.percentile).toFixed(2) + '%') +
        '<div class="rw-help">观察区间 ' + esc(q.sample_start || '—') + ' 至 ' + esc(q.sample_end || '—') + '，' + esc(q.sample_count ?? '—') + ' 个有效样本；越高表示相对自身历史越贵</div></td></tr>';
    }).join('');
    return '<div class="tablebox"><table><thead><tr><th>指标与口径</th><th>最新有效值</th><th>约20交易日变化</th><th>历史估值分位</th></tr></thead><tbody>' +
      rows + '</tbody></table></div>' + note('估值倍数越高表示市场定价越贵；历史分位越高表示相对该股自身观察区间越贵。观察区间长度有限时，分位不代表跨行业可比估值。');
  }
  function financeHtml(f) {
    if (!f || f.status !== 'ok') return note((f && f.reason) || '本地财务数据尚未覆盖，不生成空白分析。');
    const p = f.profitability || {}, q = f.quality || {}, rk = f.risk || {}, g = f.growth_quality || {};
    const keys = ['revenue_yoy_cum', 'parent_np_yoy_cum', 'deduct_np_yoy_cum', 'gross_margin_cum', 'net_margin_cum', 'roe_cum',
      'revenue_q_yoy', 'parent_np_q_yoy', 'cfo_to_parent_np', 'cfo_to_revenue', 'accounts_receivable_yoy', 'inventory_yoy',
      'debt_ratio', 'current_ratio', 'quick_ratio', 'cash_to_short_term_debt'];
    const pick = k => (p[k] != null ? p[k] : q[k] != null ? q[k] : rk[k] != null ? rk[k] : g[k]);
    const rows = keys.filter(k => pick(k) != null).map(k => {
      const info = FIN[k] || [k, '按本地财报口径计算', '—', '—'];
      const v = pick(k);
      return '<tr><td>' + esc(info[0]) + '<div class="rw-help">' + esc(info[1]) + '</div></td>' +
        '<td>' + esc(Number(v).toFixed(2)) + ' ' + esc(info[2]) + '</td>' +
        '<td>' + esc(info[3]) + '</td></tr>';
    }).join('');
    const gradeRows = ['facts', 'inferences', 'hypotheses', 'unanswerable'].map(k => {
      const items = (f.judgements || {})[k] || [];
      if (!items.length) return '';
      const label = { facts: '已核实事实', inferences: '分析推断', hypotheses: '待验证假设', unanswerable: '当前无法判断' }[k];
      return '<h3>' + label + '</h3><ul class="panel-caption">' + items.slice(0, 8).map(x =>
        '<li>' + esc(typeof x === 'string' ? x : (x.conclusion || x.text || '')) + '</li>').join('') + '</ul>';
    }).join('');
    return '<div class="grid" style="margin-bottom:10px">' +
      '<div class="card"><div class="k">报告期</div><div class="v small">' + esc(f.data_cutoff || '—') + '</div></div>' +
      '<div class="card"><div class="k">公告日</div><div class="v small">' + esc(f.published_at || '—') + '</div></div>' +
      '<div class="card"><div class="k">财报口径</div><div class="v small">合并报表</div></div>' +
      '<div class="card"><div class="k">数据来源</div><div class="v small">' + esc(f.source || '本地历史库') + '</div></div></div>' +
      (rows ? '<div class="tablebox"><table><thead><tr><th>指标与解释</th><th>数值</th><th>统计期间 / 比较基准</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '') +
      note('同比是与上年同期比较；单季度数据由累计值差分得到（Q3单季=三季度累计-半年累计），资产负债表为时点值不做差分。现金流比率中的分子是经营活动现金净流入，分母为归母净利润或营业收入，大于1表示利润或收入的现金回收较好。') +
      gradeRows + note('免费数据源返回的是当前最新修订版本，无法还原首次披露版本，因此历史版本不可追溯，不应用于严格回测。');
  }
  function showDriver(code) {
    const box = document.getElementById('rwDriverDetail'); if (!box) return;
    box.innerHTML = '<div class="empty">正在读取公司证据…</div>';
    get('/api/stock-driver/report/' + encodeURIComponent(code)).then(d => {
      const f = d.financial_fundamentals || {}, j = d.judgements || {};
      const factors = Object.values((d.driver_evidence || {}).factors || {}).map(x =>
        '<div class="rw-metric"><b>' + esc(standardizeMetrics(x.label || '驱动因素')) + '</b><div class="rw-help">证据状态：' +
        esc(standardizeMetrics(x.status || '—')) + '；可用证据：' + esc(standardizeMetrics((x.available || []).join('；')) || '无') +
        '；缺失：' + esc(standardizeMetrics((x.missing || []).join('、')) || '无') + '</div></div>').join('');
      const facts = (j.facts || []).length, infers = (j.inferences || []).length;
      const unknown = (j.unanswerable || []).length;
      box.innerHTML = card(code + ' 公司研究证据', kv([
        ['数据截止', f.data_cutoff || '—'],
        ['证据概况', '已核实事实 ' + facts + ' 条 · 分析推断 ' + infers + ' 条 · 无法判断 ' + unknown + ' 项'],
        ['分析日', (d.valuation_change || {}).analysis_date || '—'],
      ]) + '<h3>估值：计算口径与历史位置</h3>' + valuationHtml(d) +
        '<h3>财务基本面与盈利质量</h3>' + financeHtml(f) +
        '<h3>驱动因素证据状态</h3>' + (factors || note('暂无可核对的驱动因素证据。')) +
        '<h3>研究判断与证据分级</h3>' + note('已核实事实来自本地数据记录；分析推断是基于这些记录的解释；待验证假设尚未被证实，不能当作事实使用。'));
    }).catch(e => { box.innerHTML = '<div class="k" style="color:#fca5a5">' + esc(e.message) + '</div>'; });
  }
  function company() {
    const stocks = state.stocks?.items || [], tasks = state.tasks?.items || [];
    const chain = state.chainCompanies || {}, items = chain.companies || [];
    let h = card('公司研究清单：来源、理由与阶段', note('来源分为产业研究发现、市场机会扫描与人工纳入。扫描候选不等于已验证的受益公司；只有完成研究与证据核验后才会形成决策。点击行查看该公司的完整研究链路。') +
      (items.length ? table(items.slice(0, 30).map(x => ({ code: x.code, name: x.name,
        source: x.source_label, reason: (x.reason || '').slice(0, 46), industry: x.industry || '—',
        stage: B(G.task, x.stage, x.stage), result: [x.has_deep_report ? '深度报告' : '',
          x.has_research_result ? '研究结论' : '', x.has_ai_work ? 'AI研判' : '',
          x.decision_status ? '决策：' + x.decision_status : ''].filter(Boolean).join(' · ') || '尚未形成' })),
        [['代码', 'code'], ['名称', 'name'], ['入选来源', 'source'], ['入选理由', 'reason'],
         ['所属行业', 'industry'], ['研究阶段', 'stage'], ['已形成成果', 'result'], ['', 'code', 'click']]) :
        '<div class="rw-empty">当前没有可展示的公司研究记录。</div>') +
      note('“产业链环节”在现有公司映射数据中为空，界面不推断公司所处环节；受益逻辑仅在有真实记录时展示。'), items.length + ' 家研究对象');
    h += '<div id="rwChainDetail"></div>';
    h += '<div class="toolbar"><input id="rwDriverCode" class="rw-key" placeholder="输入股票代码，如 sh.600188" value="sh.600188">' +
      '<button id="rwDriverRun">读取公司研究证据</button><span id="rwDriverMsg" class="k"></span></div><div id="rwDriverDetail"></div>';
    h += card('有限步骤研究任务', table(tasks.map(t => ({ id: t.task_id, code: t.code, source: B(G.source, t.source_type),
      status: B(G.task, t.status), steps: (t.step_count ?? 0) + '/' + (t.max_steps ?? 0), model: B(G.mode, t.model_mode, t.model_used || '未调用') })),
      [['研究任务', 'id'], ['股票', 'code'], ['来源', 'source'], ['研究状态', 'status'], ['完成步骤', 'steps'], ['使用模型', 'model']]) +
      note('“部分完成，仍有研究缺口”表示研究已执行但证据不足，不等于研究结论可靠。'));
    h += '<div class="toolbar"><input id="rwTaskCode" class="rw-key" placeholder="输入股票代码，如 sh.600188">' +
      '<select id="rwTaskMode"><option value="inherit">跟随全局默认</option><option value="local">仅使用本地模型</option>' +
      '<option value="deepseek">优先使用深度模型</option></select><button id="rwTaskRun">启动单项研究</button>' +
      '<span id="rwTaskMsg" class="k"></span></div><div id="rwTaskDetail"></div>';
    setTimeout(() => {
      const dr = document.getElementById('rwDriverRun');
      if (dr) dr.onclick = async () => {
        const code = (document.getElementById('rwDriverCode').value || '').trim();
        document.getElementById('rwDriverMsg').textContent = '读取中…';
        try { showDriver(code); document.getElementById('rwDriverMsg').textContent = ''; }
        catch (e) { document.getElementById('rwDriverMsg').textContent = '失败：' + e.message; }
      };
      const tb = document.getElementById('rwTaskRun');
      if (tb) tb.onclick = async () => {
        const code = (document.getElementById('rwTaskCode').value || '').trim();
        if (!code) { document.getElementById('rwTaskMsg').textContent = '请输入股票代码'; return; }
        const mode = document.getElementById('rwTaskMode').value;
        document.getElementById('rwTaskMsg').textContent = '正在启动（研究步骤与工具范围受限）…';
        try { const r = await postLocal('/api/research/task/run', { code, mode: mode === 'inherit' ? undefined : mode });
          document.getElementById('rwTaskMsg').textContent = '研究任务：' + B(G.task, r.status) +
            ' · 实际模型 ' + (r.model_used || '未调用') + ' · 任务编号见下方';
          await loadAll(); showTask(r.task_id);
        } catch (e) { document.getElementById('rwTaskMsg').textContent = '失败：' + e.message; }
      };
      document.querySelectorAll('#rw-body-company .tablebox tbody tr').forEach((tr, i) => {
        const it = items[i];
        if (it) tr.onclick = () => showChain(it.code);
        else { const t = tasks[i]; if (t) tr.onclick = () => showTask(t.task_id); }
      });
    }, 0);
    return h + card('本地行情与证据评分', table(stocks.slice(0, 25).map(x => ({ code: x.code, name: x.name,
      state: B(G.task, x.state, x.state), score: scoreText(x.score), price: x.current_price,
      change: x.pct_change == null ? '—' : Number(x.pct_change).toFixed(2) + '%' })),
      [['代码', 'code'], ['名称', 'name'], ['研究进度', 'state'], ['证据评分', 'score'], ['现价（元）', 'price'], ['当日涨跌', 'change']]) +
      note('现价与当日涨跌来自本地行情；证据评分只衡量证据完整程度，不是投资建议或收益预测。')) +
      err('stocks') + err('tasks') + err('chainCompanies');
  }
  async function showChain(code) {
    const box = document.getElementById('rwChainDetail'); if (!code || !box) return;
    box.innerHTML = '<div class="empty">正在读取完整研究链路…</div>';
    try {
      const d = await get('/api/research-chain/company/' + encodeURIComponent(code));
      const e = d.entry || {}, r = d.research_result || {}, dec = d.decision || {}, opp = d.opportunity || {};
      const ai = (d.ai_work || [])[0] || {};
      const stage = (label, value, detail) => '<div class="rw-metric"><b>' + esc(label) + '</b>' +
        '<div class="rw-help">' + esc(value || '尚无记录') + (detail ? ' · ' + esc(detail) : '') + '</div></div>';
      box.innerHTML = card(code + ' · 完整研究链路',
        stage('① 研究对象从哪里来', e.source_label, e.benefit_logic ? '受益逻辑：' + e.benefit_logic : '') +
        stage('② 为什么值得研究', e.reason || (d.subject?.evidence_ref?.final_verdict) ||
          ((opp.payload?.trigger_conditions || []).join('；')), '数据截止 ' + (e.data_cutoff || opp.data_cutoff || '—')) +
        (opp.payload?.causal_chain?.length ? stage('发现线索与因果链', opp.payload.causal_chain.join(' → '),
          '发现日 ' + (opp.discovery_date || '—')) : '') +
        stage('③ 行业与产业线索', e.industry, e.chain_role_note || '产业链环节：' + (e.chain_role || '未登记')) +
        stage('④ 深度研究', d.deep_report ? (d.deep_report.conclusion_label || d.deep_report.conclusion) : '尚无正式深度研究报告',
          d.deep_report ? ('报告日 ' + d.deep_report.research_date + ' · 数据截止 ' + d.deep_report.data_cutoff) : '') +
        stage('⑤ 研究任务与结论', d.research_task ? B(G.task, d.research_task.status) : '尚未创建研究任务',
          r.questions?.length ? ('识别 ' + r.questions.length + ' 个研究问题，' + (r.gaps || []).length + ' 项缺口') : '') +
        stage('⑥ AI实际研判', ai.core_logic ? String(ai.core_logic).slice(0, 150) : '尚无AI研究输出',
          ai.conclusion ? ('研判：' + ai.conclusion + ' · 置信度 ' + (ai.confidence || '—')) : '') +
        stage('⑦ 决策记录', dec.status ? dec.status : '尚未形成决策', dec.decision_date || '') +
        stage('⑧ 后续跟踪', (dec.tracking || []).map(t => t.logic_state || t.status).join('、') || '尚无跟踪记录',
          dec.next_review_condition || '') +
        (r.counter_evidence?.length ? '<h3>反面证据</h3><ul class="panel-caption">' + r.counter_evidence.slice(0, 4).map(x =>
          '<li>' + esc(typeof x === 'string' ? x : (x.text || '')) + '</li>').join('') + '</ul>' : '') +
        (r.gaps?.length ? '<h3>待补充的证据</h3><ul class="panel-caption">' + r.gaps.slice(0, 6).map(x =>
          '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') +
        note('缺失环节按未执行或待补充显示，不用扫描记录替代研究结论。') +
        tech('研究链路技术追溯', {
          opportunity_id: e.opportunity_id, subject_id: d.subject?.subject_id,
          task_id: d.research_task?.task_id, synthesis_id: ai.synthesis_id,
          decision_id: dec.decision_id, autonomous_runs: d.autonomous_runs,
        }));
    } catch (e) { box.innerHTML = '<div class="k" style="color:#fca5a5">' + esc(e.message) + '</div>'; }
  }
  async function showTask(id) {
    const box = document.getElementById('rwTaskDetail'); if (!box) return;
    box.innerHTML = '<div class="empty">正在读取研究轨迹…</div>';
    try { const d = await get('/api/research/task/' + encodeURIComponent(id));
      const r = d.result || {};
      const list = (arr, n) => (arr || []).slice(0, n || 8).map(x => '<li>' + esc(typeof x === 'string' ? x : JSON.stringify(x)) + '</li>').join('') || '<li>暂无记录</li>';
      box.innerHTML = card('研究任务 · ' + B(G.task, d.status) + ' · 来源 ' + B(G.source, d.source_type),
        kv([['研究状态', B(G.task, r.status || d.status)], ['实际使用模型', d.model_used || '未调用'],
          ['研究问题', (r.questions || []).length + ' 项'], ['正面证据', (r.supporting_evidence || []).length + ' 条'],
          ['反面证据', (r.counter_evidence || []).length + ' 条'], ['数据缺口', (r.gaps || []).length + ' 项']]) +
        '<h3>本次研究要回答的问题</h3><ul class="panel-caption">' + list(r.questions) + '</ul>' +
        '<h3>支持投资逻辑的证据</h3><ul class="panel-caption">' + list(r.supporting_evidence) + '</ul>' +
        '<h3>反向检验证据</h3><ul class="panel-caption">' + list(r.counter_evidence) + '</ul>' +
        '<h3>数据缺口</h3><ul class="panel-caption">' + list(r.gaps) + '</ul>' +
        '<h3>综合研究结论</h3><p class="panel-caption">' + esc((r.synthesis || {}).core_logic || r.note || '尚未形成综合结论') + '</p>' +
        note('研究可以提出假设，但假设不会被写成已核实事实；缺口不会被推测填补。') +
        tech('任务编号、模型调用与研究轨迹', {
          research_task_id: id, opportunity_id: d.opportunity_id, source_type: d.source_type,
          output_ref: r.output_ref || d.output_ref, model_calls: r.model_calls || [],
          trace: d.trace, tool_results: r.tool_results || {}, synthesis: r.synthesis || {},
        }));
    } catch (e) { box.innerHTML = '<div class="k" style="color:#fca5a5">' + esc(e.message) + '</div>'; }
  }

  /* ===================== 视图五：AI研究中心 ===================== */
  function aiCenter() {
    const s = state.config || {}, m = state.model || {}, ai = state.ai || {};
    const key = s.deepseek_key || {}, calls = m.recent_calls || [], last = s.last_test || {};
    const work = (state.chainAI || {}).ai_work || [];
    let h = card('AI实际完成的研究工作', note('以下为已成功写入的AI研究成果，展示研究对象、研究逻辑、正反证据、缺口与后续跟踪指标。模型、耗时与token仅作为技术审计放在每条成果的折叠区域。') +
      (work.length ? work.slice(0, 8).map(w => '<div class="rw-metric" style="margin-bottom:12px"><div class="top"><b>' +
        esc(w.code) + ' ' + esc(w.name || '') + '</b><span class="panel-caption">' + esc(w.research_type) +
        ' · ' + esc(w.conclusion || '未形成结论') + ' · 置信度 ' + esc(w.confidence || '—') +
        ' · ' + esc(w.created_at || '') + '</span></div><div style="margin-top:8px">' +
        '<div class="rw-help">核心逻辑：' + esc((w.core_logic || '—').slice(0, 200)) + '</div>' +
        (w.facts?.length ? '<div class="rw-help">事实依据：' + esc(w.facts.slice(0, 2).map(x => typeof x === 'string' ? x : (x.detail || x.text || '')).join(' / ')) + '</div>' : '') +
        (w.counter_evidence?.length ? '<div class="rw-help">反面证据：' + esc(w.counter_evidence.slice(0, 2).map(x => typeof x === 'string' ? x : (x.detail || x.text || '')).join(' / ')) + '</div>' : '') +
        (w.data_gaps?.length ? '<div class="rw-help">证据缺口：' + esc(w.data_gaps.slice(0, 3).join(' / ')) + '</div>' : '') +
        (w.next_metrics?.length ? '<div class="rw-help">后续跟踪：' + esc(w.next_metrics.slice(0, 3).join(' / ')) + '</div>' : '') +
        tech('模型与技术审计', w.technical) + '</div></div>').join('') :
        '<div class="rw-empty">当前没有已成功完成的AI研究输出。</div>'), work.length + ' 项研究成果');
    h += card('模型配置与调用策略', kv([
      ['配置状态', key.configured ? '已配置 ' + (key.masked || '') : '未配置'],
      ['密钥来源', key.source || '—'], ['深度模型', s.deepseek_model || '—'],
      ['本地模型', (s.local_model || '—') + (s.local_available ? '（可用）' : '（不可用）')],
      ['深度模型可用性', key.configured ? (last.status === 'success' ? '连接已验证' : '已配置，尚未验证') : '未配置'],
      ['全局默认策略', B(G.mode, s.global_policy?.mode)],
      ['最近连接测试', last.status ? last.status + ' · ' + (last.latency_ms ?? '—') + 'ms' : '未测试'],
      ['每次任务调用上限', s.budgets?.max_calls_per_task ?? '—'], ['每日调用上限', s.budgets?.daily_call_limit ?? '—'],
    ]) + note('密钥只在本机配置文件保存，前端不显示完整密钥；连接测试成功不等于已参与实际研究。'), '不暴露密钥');
    h += '<div class="toolbar"><input id="rwKey" type="password" class="rw-key" placeholder="粘贴深度模型 API Key（不会显示在页面）" autocomplete="off">' +
      '<button id="rwKeySave">保存</button><button id="rwKeyReplace">修改 / 替换</button>' +
      '<button id="rwKeyTest">测试连接</button><button id="rwKeyClear">清除配置</button></div>' +
      '<div id="rwKeyMsg" class="k" style="margin-top:8px"></div>';
    h += '<div class="toolbar" style="margin-top:10px"><label class="k">全局默认</label><select id="rwPolicyMode">' +
      ['auto', 'local', 'deepseek'].map(x => '<option value="' + x + '"' + (s.global_policy?.mode === x ? ' selected' : '') + '>' + B(G.mode, x) + '</option>').join('') +
      '</select><button id="rwPolicySave">保存模式</button><span id="rwPolicyMsg" class="k"></span></div>' +
      help('自动选择：常规整理用本地模型，复杂研究与反向检验在预算允许时使用深度模型；仅本地模型：不调用外部服务；优先深度模型：实际调用深度模型，失败不会静默改用本地模型。');
    h += card('真实研究调用记录', table(calls.map(c => ({
      time: c.selected_at, code: c.code || '—', source: B(G.source, c.source_type),
      task: B(G.step, c.task_type), mode: B(G.mode, c.selection_mode),
      provider: c.provider, model: c.model, reason: plainReason(c.reason).slice(0, 56),
      tokens: ((c.input_tokens ?? '—') + ' / ' + (c.output_tokens ?? '—')),
      cost: c.cost_cny ?? '未知', status: c.status === 'success' ? '调用成功' : c.status,
      latency: (c.latency_ms ?? '—') + 'ms',
    })),
      [['时间', 'time'], ['股票', 'code'], ['机会来源', 'source'], ['研究环节', 'task'],
       ['选择策略', 'mode'], ['提供方', 'provider'], ['模型', 'model'],
       ['选择理由', 'reason'], ['输入/输出 token', 'tokens'], ['费用', 'cost'],
       ['调用状态', 'status'], ['耗时', 'latency']]) +
      note('token 是模型处理的文本单位，不是信息可靠度；费用信息在无法取得可信单价时显示为“未知”，不会估算。调用成功只表示模型返回成功，不代表研究结论正确。') +
      tech('调用审计编号与研究任务关联', calls.map(c =>
        ({ call_id: c.call_id, research_task_id: c.research_task_id, opportunity_id: c.opportunity_id,
           source_type: c.source_type, evidence_fingerprint: c.evidence_fingerprint,
           prompt_version: c.prompt_version, status: c.status, error: c.error }))), calls.length + ' 条');
    setTimeout(() => {
      const msg = id => document.getElementById(id);
      const save = async () => {
        const v = msg('rwKey').value.trim();
        if (!v) { msg('rwKeyMsg').textContent = '请输入 Key'; return; }
        msg('rwKeyMsg').textContent = '正在安全写入本机配置文件…';
        try { await postLocal('/api/model/config/key', { api_key: v });
          msg('rwKey').value = ''; msg('rwKeyMsg').textContent = '已保存（仅状态可见）；可点击测试连接验证'; await loadAll(); }
        catch (e) { msg('rwKeyMsg').textContent = '失败：' + e.message; }
      };
      msg('rwKeySave').onclick = save; msg('rwKeyReplace').onclick = save;
      msg('rwKeyTest').onclick = async () => {
        msg('rwKeyMsg').textContent = '正在发起真实连接请求…';
        try { const r = await postLocal('/api/model/config/test', {});
          msg('rwKeyMsg').textContent = r.status === 'success'
            ? '连接成功 · ' + r.model + ' · ' + r.latency_ms + 'ms'
            : '连接失败：' + (r.error || '未知原因'); await loadAll(); }
        catch (e) { msg('rwKeyMsg').textContent = '失败：' + e.message; }
      };
      msg('rwKeyClear').onclick = async () => {
        msg('rwKeyMsg').textContent = '正在清除…';
        try { await postLocal('/api/model/config/key', {}, 'DELETE');
          msg('rwKeyMsg').textContent = '已清除本机文件中保存的 Key'; await loadAll(); }
        catch (e) { msg('rwKeyMsg').textContent = '失败：' + e.message; }
      };
      msg('rwPolicySave').onclick = async () => {
        try { await postLocal('/api/model/policy', { mode: msg('rwPolicyMode').value });
          msg('rwPolicyMsg').textContent = '已保存'; await loadAll(); }
        catch (e) { msg('rwPolicyMsg').textContent = '失败：' + e.message; }
      };
    }, 0);
    return h + err('config') + err('model') + err('ai') + err('chainAI');
  }

  /* ===================== 视图六：决策审阅 ===================== */
  function decisions() {
    const d = state.decisions || {}, items = d.items || [];
    const chain = state.chainDecisions || {}, records = chain.decisions || [];
    let h = card('决策审阅：判断、证据与后续跟踪', note('每条决策都能追溯到公司、研究任务、AI研判与证据。点击行查看完整判断链；公司研究是过程，决策审阅是研究完成后的判断记录。') +
      (records.length ? table(records.map(x => ({ code: x.code, name: x.name, status: x.status,
        source: B(G.source, x.source_type, x.source_type), date: x.decision_date,
        logic: (x.core_logic || '').slice(0, 66),
        track: (x.tracking || []).map(t => t.logic_state || t.status).join('、') || '—' })),
        [['代码', 'code'], ['名称', 'name'], ['判断', 'status'], ['决策来源', 'source'],
         ['形成日期', 'date'], ['核心逻辑', 'logic'], ['跟踪状态', 'track'], ['', 'code', 'click']]) :
        '<div class="rw-empty">当前没有可展示的决策记录。</div>') +
      note('“正式推荐”需同时满足 AI 研判与证据门槛；“重点观察”表示证据尚不足以形成正式推荐；“暂不推荐”是当前证据下的结论，不是对公司质量的永久否定。'));
    h += '<div id="rwDecisionDetail"></div>';
    setTimeout(() => {
      document.querySelectorAll('#rw-body-decisions .tablebox tbody tr').forEach((tr, i) => {
        tr.onclick = () => showChainDecision(records[i]?.code || items[i]?.code);
      });
    }, 0);
    return h + err('decisions') + err('chainDecisions');
  }
  async function showChainDecision(code) {
    const box = document.getElementById('rwDecisionDetail'); if (!code || !box) return;
    box.innerHTML = '<div class="empty">正在读取判断链…</div>';
    try {
      const records = (state.chainDecisions || {}).decisions || [];
      const x = records.find(r => r.code === code);
      if (!x) return showDecision(code);
      const link = (label, value) => '<div class="rw-metric"><b>' + esc(label) + '</b><div class="rw-help">' + esc(value || '尚无记录') + '</div></div>';
      box.innerHTML = card('判断链 · ' + code + ' · ' + x.status,
        link('决策对象', x.name + ' · ' + x.industry) +
        link('决策来源', B(G.source, x.source_type, x.source_type) + ' · 研究周期 ' + (x.research_cycle || '—')) +
        link('对应研究任务', x.research_task_id ? (x.research_status ? '已完成（' + x.research_status + '）' : '已关联') : '未关联研究任务') +
        link('对应AI成果', x.ai_synthesis_id ? '已关联' : '未关联') +
        link('证据完整度', x.evidence_completeness || '—') +
        '<h3>核心判断</h3><p class="k">' + esc(x.core_logic || '—') + '</p>' +
        '<h3>支持证据</h3><ul class="panel-caption">' + (x.supporting_evidence || []).slice(0, 5).map(v =>
          '<li>' + esc(typeof v === 'string' ? v : (v.text || '')) + '</li>').join('') + '</ul>' +
        '<h3>反面证据</h3><ul class="panel-caption">' + (x.counter_evidence || []).slice(0, 5).map(v =>
          '<li>' + esc(typeof v === 'string' ? v : (v.text || '')) + '</li>').join('') + '</ul>' +
        '<h3>判断成立条件</h3><div class="rw-help">' + esc(x.entry_conditions || '—') + '</div>' +
        '<h3>判断失效条件</h3><div class="rw-help">' + esc(x.invalidation_conditions || '—') + '</div>' +
        '<h3>主要风险</h3><div class="rw-help">' + esc(x.risks || '—') + '</div>' +
        '<h3>后续跟踪计划</h3><div class="rw-help">' + esc(x.next_review_condition || '—') +
        ' · 跟踪状态：' + ((x.tracking || []).map(t => t.logic_state || t.status).join('、') || '尚无记录') + '</div>' +
        note('该决策由规则引擎结合AI研判形成，证据不足时按缺口披露；不存在“因出现在扫描名单中而自动生成决策”的情况。') +
        tech('决策技术追溯', { decision_id: x.decision_id, research_task_id: x.research_task_id,
          ai_synthesis_id: x.ai_synthesis_id, has_deep_report: x.has_deep_report }));
    } catch (e) { box.innerHTML = '<div class="k" style="color:#fca5a5">' + esc(e.message) + '</div>'; }
  }
  async function showDecision(code) {
    const box = document.getElementById('rwDecisionDetail'); if (!code || !box) return;
    box.innerHTML = '<div class="empty">正在读取证据链…</div>';
    try {
      if (!detailCache[code]) detailCache[code] = await get('/api/recommendation/detail/' + encodeURIComponent(code));
      const d = detailCache[code], dec = d.decision || {}, ai = d.ai || {}, out = ai.output || {};
      const payload = dec.payload || {};
      box.innerHTML = card('决策证据链 · ' + code + ' · ' + dec.status,
        '<p class="k">' + esc(dec.core_logic || '—') + '</p>' +
        kv([['研究结论', dec.status || '—'], ['形成日期', dec.decision_date || '—'],
          ['模型研判', out.ai_status || out.status || '—'], ['实际使用模型', ai.model || '—'],
          ['关联研究任务', payload.research_task_id || '—'], ['研究完成情况', B(G.task, payload.research_status)],
          ['待补充证据', ((payload.data_gaps || []).length) + ' 项'],
          ['历史决策版本', (d.history || []).length + ' 条']]) +
        '<h3>支持证据</h3><ul class="panel-caption">' + (dec.supporting_evidence || []).slice(0, 5).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' +
        '<h3>反面证据</h3><ul class="panel-caption">' + (dec.counter_evidence || []).slice(0, 5).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' +
        note('研究结论只依据已列示证据；正面与反面证据分别保留，待补充证据未被推测填补。') +
        tech('证据指纹、模型选择理由与原始输出', {
          evidence_fingerprint: ai.evidence_fingerprint, model_selection: payload.ai_model_selection,
          research_task_id: payload.research_task_id, raw_ai_output: out,
        }));
    } catch (e) { box.innerHTML = '<div class="k" style="color:#fca5a5">' + esc(e.message) + '</div>'; }
  }

  /* ===================== 视图七：跟踪验证 ===================== */
  function verification() {
    const t = state.tracking || {}, items = t.items || [], ot = state.oppTrack || {};
    const sig = state.signals || {};
    let h = card('决策跟踪', kv([['跟踪记录', items.length],
      ['尚无完整的未来行情数据', t.states?.no_future_data || 0],
      ['跟踪期已完成', t.states?.mature || 0], ['机会数据待复核', ot.pending_changes ?? '—']]) +
      note('3/6/12 周分别按 15/30/60 个交易日观察。跟踪期未满时显示“尚无完整的未来行情数据”，表示数据尚未成熟，不是系统故障。') +
      table(items.map(x => ({ code: x.code, status: x.status, date: x.decision_date,
        price: B(G.price, x.price_state), logic: B(G.logic, x.logic_state),
        cycles: Object.entries(x.cycles || {}).map(([k, v]) => k + '：' + B(G.price, v?.state || v)).join(' · ') })),
        [['代码', 'code'], ['研究结论', 'status'], ['决策日期', 'date'], ['价格表现', 'price'],
         ['投资逻辑验证', 'logic'], ['3/6/12周观察', 'cycles']]), '不误报未成熟');
    h += card('历史信号实证', note((sig.warning || '历史统计不等于未来收益') +
      ' 本节是独立历史研究，与当期机会池分开统计，不能作为单只股票的收益预测。') +
      tech('历史统计明细', { as_of: sig.as_of, stability: sig.stability_by_year,
        robustness: sig.robustness, limitations: sig.limitations }), '独立历史研究');
    return h + err('tracking') + err('oppTrack') + err('signals');
  }

  /* ===================== 视图八：系统与研究管理 ===================== */
  function system() {
    const p = state.pipeline || {}, u = state.update || {}, tasks = state.tasks?.items || [];
    let h = card('研究编排与数据更新', kv([
      ['研究流程', B(G.flow, p.status)], ['数据截止', p.data_cutoff || '—'],
      ['最近完整运行', p.last_full_run_at || '—'], ['最近数据更新', B(G.flow, u.run?.status || u.status)],
      ['更新数据截止', u.run?.data_cutoff || '—'], ['研究任务', tasks.length],
    ]) + note('数据更新只补充本地已有股票池的缺失数据；更新成功表示数据处理完成，不代表所有股票都有完整证据。'));
    h += '<div class="toolbar"><button id="rwUpdate">启动一次本机更新</button><span id="rwUpdateMsg" class="k">自动与手动共用同一编排；更新期间页面保持可读</span></div>';
    h += card('任务与研究边界', table(tasks.map(t => ({ id: t.task_id, code: t.code, status: B(G.task, t.status),
      steps: (t.step_count ?? 0) + '/' + (t.max_steps ?? 0), model: B(G.mode, t.model_mode, t.model_used || '—') })),
      [['研究任务', 'id'], ['股票', 'code'], ['研究状态', 'status'], ['完成步骤', 'steps'], ['使用模型', 'model']]) +
      note('研究任务在固定步骤与白名单工具范围内执行；任务状态描述的是执行进度，不是投资结论。'));
    setTimeout(() => { const b = document.getElementById('rwUpdate'); if (!b) return;
      b.onclick = async () => { try { await postLocal('/api/update/start', {});
        document.getElementById('rwUpdateMsg').textContent = '已触发，可在本地状态接口查看进度'; await loadAll(); }
        catch (e) { document.getElementById('rwUpdateMsg').textContent = '失败：' + e.message; } }; }, 0);
    return h + err('pipeline') + err('update') + err('tasks');
  }

  const RENDER = { cockpit, admission, industry, company, aiCenter, decisions, verification, system };
  function showView(id) {
    if (!RENDER[id]) id = 'cockpit';
    nav.querySelectorAll('[data-rwview]').forEach(b => b.classList.toggle('active', b.dataset.rwview === id));
    VIEWS.forEach(([v]) => document.getElementById('rw-view-' + v).classList.toggle('active', v === id));
    document.getElementById('rwCurrent').textContent = '当前视图：' + (VIEWS.find(v => v[0] === id) || VIEWS[0])[1];
    const body = document.getElementById('rw-body-' + id);
    body.innerHTML = '<div class="empty">正在读取真实数据…</div>';
    Promise.resolve().then(() => { body.innerHTML = RENDER[id](); });
  }
  nav.addEventListener('click', e => {
    const b = e.target.closest('button[data-rwview]');
    if (!b || !nav.contains(b)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    showView(b.dataset.rwview);
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) { /* non-browser DOM */ }
  }, true);

  async function loadAll() {
    const calls = [
      ['ai', '/api/ai/status'], ['config', '/api/model/config/status'], ['model', '/api/model/status'],
      ['admission', '/api/admission/summary'], ['admissionItems', '/api/admission/opportunities?limit=80'],
      ['autonomous', '/api/autonomous/summary'], ['tasks', '/api/research/tasks?limit=100'],
      ['decisions', '/api/recommendation/list?limit=100'], ['tracking', '/api/decision-tracking/summary?limit=100'],
      ['pipeline', '/api/research-pipeline/status'], ['market', '/api/market/environment'],
      ['opportunities', '/api/opportunities?limit=50'], ['industry', '/api/research/industry-dashboard'],
      ['stocks', '/api/stocks?limit=30'], ['oppTrack', '/api/tracking/overview'],
      ['signals', '/api/research/data/signals'], ['update', '/api/update/status'],
      ['chainOverview', '/api/research-chain/overview'],
      ['chainIndustries', '/api/research-chain/industries?limit=30'],
      ['chainCompanies', '/api/research-chain/companies?limit=60'],
      ['chainAI', '/api/research-chain/ai-work?limit=30'],
      ['chainDecisions', '/api/research-chain/decisions?limit=40'],
    ];
    await Promise.all(calls.map(async ([k, url]) => { try { state[k] = await get(url); }
      catch (e) { state[k] = { error: e.message }; } }));
  }
  document.getElementById('rwRefresh').onclick = async () => { await loadAll(); showView('cockpit'); };
  loadAll().then(() => showView('cockpit'));
})();
