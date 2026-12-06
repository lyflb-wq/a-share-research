/* DEV_TASK_029 — information architecture only.
 * Reorganises the 14 existing first-level tabs into 8, using subviews inside
 * existing panels. No renderer, data loader, research result or API is changed.
 * Existing DOM nodes are MOVED (never cloned), so listeners and async loads
 * keep working. Hidden tabs keep their panels and are recorded for restoration.
 */
(() => {
  'use strict';
  const nav = document.querySelector('nav.workspace-nav');
  const panels = document.getElementById('workspacePanels');
  if (!nav || !panels) return;
  // Idempotence: a second load (cache bust / future skin) must not duplicate
  // sub-navigation, panels, listeners or nav buttons.
  if (document.getElementById('nav029-subnav-industry') || window.__dev029Applied) return;
  window.__dev029Applied = true;

  const tab = id => nav.querySelector('button.workspace-tab[data-panel="' + id + '"]');
  const panel = id => document.getElementById('panel-' + id);
  const originalOrder = Array.from(nav.querySelectorAll('button.workspace-tab[data-panel]')).map(b => b.dataset.panel);

  /* 1. Remove first-level buttons only. Merged panels stay as subviews;
   *    hidden panels stay intact and are recorded for future restoration. */
  const hiddenTabs = [];
  const record = (id, b, reason) => hiddenTabs.push({
    id, label: b.textContent.trim(), index: originalOrder.indexOf(id),
    panelId: 'panel-' + id, reason, removedFromNavOnly: true,
  });
  ['ai', 'strategy'].forEach(id => {
    const b = tab(id);
    if (!b) return;
    record(id, b, 'hidden_entry_retained');
    b.remove();
  });
  ['radar', 'industryRadar', 'companyValidation', 'industryData', 'researchProgress'].forEach(id => {
    const b = tab(id);
    if (!b) return;
    // DEV_TASK_033-C: the radar panel is a static scanner snapshot; keep the
    // panel and its data intact, but no longer expose a subview entry for it.
    record(id, b, id === 'radar' ? 'hidden_static_snapshot' : 'merged_into_subview');
    b.remove();
  });

  /* 2. Create the new first-level "行业研究" container. */
  const industryPanel = document.createElement('section');
  industryPanel.className = 'workspace-panel';
  industryPanel.id = 'panel-industry';
  industryPanel.innerHTML = '<div class="panel-heading"><h2>行业研究</h2><span class="panel-caption">025 行业机会排序与 024 产业景气指标；分数、证据、数据日期与报告链接均保留</span></div>';
  panels.appendChild(industryPanel);
  const industryBtn = document.createElement('button');
  industryBtn.className = 'workspace-tab';
  industryBtn.type = 'button';
  industryBtn.textContent = '行业研究';
  industryBtn.dataset.panel = 'industry';
  nav.appendChild(industryBtn);

  /* 3. Wrap existing panels into subviews. Source panel ids are preserved so
   *    every existing getElementById(), stampNote() and report link still works.
   */
  const groups = [
    { top: 'industry', caption: '主库实时行业景气与指标分列展示，不使用静态快照', views: [
      { label: '行业机会排序', source: 'industryRadar' },
      { label: '产业数据与景气指标', source: 'industryData' },
    ] },
    // DEV_TASK_033-C: 静态“动态候选池”子视图不再展示；雷达面板与其数据保留在 DOM 中，
    // 仅移除展示入口。四策略机会来自正式库实时扫描，继续保留。
    { top: 'opportunities', caption: '四策略正式机会，来自本地后端真实扫描', views: [
      { label: '四策略机会', source: 'opportunities' },
    ] },
    { top: 'research', caption: '个股数据库、六因素驱动、026 候选验证与研究流转状态分列展示', views: [
      { label: '股票数据库与六因素驱动', source: 'research' },
      { label: '候选个股验证与深度报告', source: 'companyValidation' },
      { label: '025/026 研究流转', source: 'researchFlow' },
    ] },
    { top: 'system', caption: '系统与数据状态、023—026 研究任务进度分列展示', views: [
      { label: '系统与数据状态', source: 'system' },
      { label: '研究任务进度', source: 'researchProgress' },
    ] },
  ];

  groups.forEach(g => {
    const top = panel(g.top);
    if (!top) return;
    const caption = top.querySelector('.panel-heading .panel-caption');
    if (caption) caption.textContent = g.caption;

    const subnav = document.createElement('div');
    subnav.className = 'nav029-subnav';
    subnav.id = 'nav029-subnav-' + g.top;
    subnav.setAttribute('role', 'tablist');
    subnav.setAttribute('aria-label', g.top + ' 内部视图');

    const wrap = document.createElement('div');
    wrap.className = 'nav029-subpanels';
    wrap.id = 'nav029-subpanels-' + g.top;

    g.views.forEach((v, i) => {
      let target;
      if (v.source === g.top) {
        // Keep the top-level panel itself as the container. Its existing
        // children (except the heading) move into a new subpanel.
        target = document.createElement('div');
        target.className = 'nav029-subpanel' + (i === 0 ? ' active' : '');
        target.id = 'nav029-sub-' + v.source;
        Array.from(top.children)
          .filter(el => !el.classList.contains('panel-heading'))
          .forEach(el => target.appendChild(el));
      } else {
        target = panel(v.source);
        if (!target && v.source === 'researchFlow') {
          // DEV_TASK_030: new subview inside the existing 个股研究 panel,
          // never a new first-level tab.
          target = document.createElement('div');
          target.className = 'nav029-subpanel';
          target.id = 'panel-researchFlow';
          target.innerHTML = '<div class="panel-heading"><h2>025/026 研究流转</h2>' +
            '<span class="panel-caption">研究对象来源、准入结论、020 深度报告与 021 跟踪状态</span></div>' +
            '<div id="mount-researchFlow" class="res-mount"><div class="empty">正在读取研究流转数据…</div></div>';
        }
        if (!target) return;
        // CRITICAL: remove workspace-panel so the original activate() in
        // dashboard-v2.js cannot toggle nested panels along with top-level ones.
        target.classList.remove('workspace-panel');
        target.classList.add('nav029-subpanel');
        if (i === 0) target.classList.add('active');
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nav029-subtab' + (i === 0 ? ' active' : '');
      btn.textContent = v.label;
      btn.setAttribute('role', 'tab');
      btn.dataset.subview = target.id;
      btn.setAttribute('aria-controls', target.id);
      subnav.appendChild(btn);
      wrap.appendChild(target);
    });

    // Insert after the heading without disturbing it.
    const heading = top.querySelector('.panel-heading');
    if (heading && heading.nextSibling) top.insertBefore(subnav, heading.nextSibling);
    else top.appendChild(subnav);
    top.insertBefore(wrap, subnav.nextSibling);

    subnav.addEventListener('click', e => {
      const b = e.target.closest('button.nav029-subtab');
      if (!b || !subnav.contains(b)) return;
      subnav.querySelectorAll('button.nav029-subtab').forEach(x => {
        const active = x === b;
        x.classList.toggle('active', active);
        x.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      Array.from(wrap.children).forEach(x => x.classList.toggle('active', x.id === b.dataset.subview));
    });
    const first = subnav.querySelector('button.nav029-subtab');
    if (first) first.setAttribute('aria-selected', 'true');
  });

  /* 4. Exactly eight first-level tabs, in the mandated order. */
  const order = ['market', 'industry', 'opportunities', 'tracking', 'research', 'signals', 'signalEvidence', 'system'];
  const frag = document.createDocumentFragment();
  order.forEach(id => { const b = tab(id); if (b) frag.appendChild(b); });
  nav.appendChild(frag);
  nav.querySelectorAll('button.workspace-tab').forEach(b => b.classList.toggle('active', b.dataset.panel === 'market'));
  panels.querySelectorAll('.workspace-panel').forEach(p => p.classList.toggle('active', p.id === 'panel-market'));

  window.__dev029HiddenTabs = hiddenTabs;
})();
